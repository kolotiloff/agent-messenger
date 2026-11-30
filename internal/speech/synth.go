//go:build (linux || windows) && (amd64 || arm64)

package speech

import (
	"bytes"
	"encoding/binary"
	"errors"
	"io"
	"math"
	"path/filepath"
	"runtime"
	"strings"
	"unsafe"

	"github.com/ebitengine/purego"
)

// The layouts here match sherpa-onnx v1.13.0 c-api.h on 64-bit targets.
// The unused model fields are zeroed, including their ABI padding.
type modelConfig struct {
	Vits struct {
		Model, Lexicon, Tokens, Data *byte
		Noise, Duration, Length      float32
		Dict                         *byte
	}
	Threads, Debug int32
	Provider       *byte
	Matcha         [7]uint64
	Kokoro         [8]uint64
	Kitten         [5]uint64
	Zipvoice       [8]uint64
	Pocket         [8]uint64
	Supertonic     [7]uint64
}

type offlineConfig struct {
	Model        modelConfig
	RuleFSTs     *byte
	MaxSentences int32
	RuleFARs     *byte
	Silence      float32
}

type generationConfig struct {
	Silence, Speed              float32
	Speaker                     int32
	Reference                   *float32
	ReferenceLen, ReferenceRate int32
	ReferenceText               *byte
	Steps                       int32
	Extra                       *byte
}

type generatedAudio struct {
	Samples *float32
	Count   int32
	Rate    int32
}

// RunSynth runs in a short-lived child so a canceled request can stop native
// inference. Text travels in UTF-8 over stdin, including on Windows.
func RunSynth(args []string, in io.Reader, out io.Writer) error {
	if len(args) != 2 || !filepath.IsAbs(args[0]) || filepath.Base(args[1]) != args[1] || !strings.HasSuffix(args[1], ".onnx") {
		return errors.New("invalid speech synthesis arguments")
	}
	text, err := io.ReadAll(io.LimitReader(in, MaxTextBytes+1))
	if err != nil || len(text) == 0 || len(text) > MaxTextBytes {
		return errors.New("invalid speech text")
	}
	resolve, closeLibrary, err := openLibrary(args[0])
	if err != nil {
		return err
	}
	defer closeLibrary()
	var create func(*offlineConfig) uintptr
	var destroy func(uintptr)
	var generate func(uintptr, string, *generationConfig, uintptr, uintptr) *generatedAudio
	var release func(*generatedAudio)
	for name, target := range map[string]any{
		"SherpaOnnxCreateOfflineTts":                &create,
		"SherpaOnnxDestroyOfflineTts":               &destroy,
		"SherpaOnnxOfflineTtsGenerateWithConfig":    &generate,
		"SherpaOnnxDestroyOfflineTtsGeneratedAudio": &release,
	} {
		address, err := resolve(name)
		if err != nil {
			return err
		}
		purego.RegisterFunc(target, address)
	}
	cString := func(value string) *byte { return &[]byte(value + "\x00")[0] }
	cfg := offlineConfig{MaxSentences: 1, Silence: 0.2}
	cfg.Model.Threads, cfg.Model.Provider = 2, cString("cpu")
	cfg.Model.Vits.Model = cString(args[1])
	cfg.Model.Vits.Tokens = cString("tokens.txt")
	cfg.Model.Vits.Data = cString("espeak-ng-data")
	cfg.Model.Vits.Noise, cfg.Model.Vits.Duration, cfg.Model.Vits.Length = 0.667, 0.8, 1
	engine := create(&cfg)
	runtime.KeepAlive(cfg)
	if engine == 0 {
		return errors.New("could not initialize speech synthesis")
	}
	defer destroy(engine)
	audio := generate(engine, string(bytes.ReplaceAll(text, []byte{0}, nil)), &generationConfig{Silence: 0.2, Speed: 1}, 0, 0)
	if audio == nil {
		return errors.New("no speech was generated")
	}
	defer release(audio)
	if audio.Samples == nil || audio.Rate < 8000 || audio.Rate > 48000 || audio.Count <= 0 || audio.Count > 20*60*audio.Rate {
		return errors.New("invalid generated audio")
	}
	pcm := make([]byte, int(audio.Count)*2)
	for i, sample := range unsafe.Slice(audio.Samples, int(audio.Count)) {
		binary.LittleEndian.PutUint16(pcm[i*2:], uint16(int16(math.Max(-1, math.Min(float64(sample), 1))*32767)))
	}
	return writeWave(out, pcm, uint32(audio.Rate))
}

func writeWave(out io.Writer, pcm []byte, rate uint32) error {
	header := []byte("RIFF\x00\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x02\x00\x10\x00data\x00\x00\x00\x00")
	binary.LittleEndian.PutUint32(header[4:], uint32(len(pcm))+36)
	binary.LittleEndian.PutUint32(header[24:], rate)
	binary.LittleEndian.PutUint32(header[28:], rate*2)
	binary.LittleEndian.PutUint32(header[40:], uint32(len(pcm)))
	if _, err := out.Write(header); err != nil {
		return err
	}
	_, err := out.Write(pcm)
	return err
}

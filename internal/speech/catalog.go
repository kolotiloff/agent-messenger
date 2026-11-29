package speech

import "runtime"

const (
	MaxTextBytes  = 80000
	voiceBase     = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/"
	runtimeBase   = "https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.0/"
	runtimePrefix = "sherpa-onnx-v1.13.0-"
)

type asset struct {
	name string
	size int64
	hash string
}

type voice struct {
	asset
	label, language, model string
}

var catalog = []voice{
	{asset{"vits-piper-ru_RU-denis-medium-int8", 21058905, "d710e29eb7854c42461d16d65d3cef753cc559639ca75806edc75ba71f23af66"}, "Denis", "ru", "ru_RU-denis-medium.onnx"},
	{asset{"vits-piper-ru_RU-dmitri-medium-int8", 21129441, "7636793307f634ce54c6e65528a91a61683114f1a6635a08caf64ba6c54e6a63"}, "Dmitri", "ru", "ru_RU-dmitri-medium.onnx"},
	{asset{"vits-piper-en_US-ljspeech-medium-int8", 21090429, "24dc3bd77dd48c291e52c297878d3437c9492f245d823d7f6a06c4bbb67f4b6b"}, "LJ Speech", "en", "en_US-ljspeech-medium.onnx"},
}

var runtimes = map[string]asset{
	"linux/amd64":   {"linux-x64-shared-lib", 9039818, "0d5a474899babc97059610804455f6907f23465ff78cd0a095f2b9aeba3df9f4"},
	"linux/arm64":   {"linux-aarch64-shared-cpu-lib", 11661850, "468007f967db27e59a7786eb13c8d6c2d21f3d10c3b2c536354f0501fa2f025a"},
	"windows/amd64": {"win-x64-shared-MT-MinSizeRel-lib", 6324285, "c32dc2bc20d7bdec06b9be15156f2062cbd3e548843c12d2bd0feb4ec3c278e4"},
	"windows/arm64": {"win-arm64-shared-MT-MinSizeRel-lib", 6074234, "c0c75223e1b819f12c31d660f98a024aa9f3bee85c4ecc66cf59f04019a4efa0"},
}

func runtimeFiles() []string {
	if runtime.GOOS == "windows" {
		return []string{"sherpa-onnx-c-api.dll", "onnxruntime.dll", "onnxruntime_providers_shared.dll"}
	}
	return []string{"libsherpa-onnx-c-api.so", "libonnxruntime.so"}
}

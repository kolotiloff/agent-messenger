package speech

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/platform"
)

type voiceState struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Language    string `json:"language"`
	Size        int64  `json:"size"`
	PackageSize int64  `json:"package_size"`
	Transferred int64  `json:"transferred"`
	Installed   bool   `json:"installed"`
	Downloading bool   `json:"downloading"`
}

type State struct {
	Voices   []voiceState `json:"voices"`
	Selected string       `json:"selected"`
	Failed   bool         `json:"download_error"`
}

type download struct {
	id     string
	cancel context.CancelFunc
	done   atomic.Int64
	size   int64
}

type Manager struct {
	ctx              context.Context
	root, executable string
	engine           asset
	mu               sync.Mutex
	active           *download
	failed           bool
	synthSlot        chan struct{}
}

func New(ctx context.Context, root, executable string) *Manager {
	engine, ok := runtimes[runtime.GOOS+"/"+runtime.GOARCH]
	if !ok {
		return nil
	}
	engine.name = runtimePrefix + engine.name
	return &Manager{ctx: ctx, root: filepath.Join(root, "speech-voices"), executable: executable, engine: engine, synthSlot: make(chan struct{}, 1)}
}

func filesReady(dir string, names []string) bool {
	for _, name := range names {
		if info, err := os.Stat(filepath.Join(dir, filepath.FromSlash(name))); err != nil || !info.Mode().IsRegular() {
			return false
		}
	}
	return true
}

func engineReady(dir string) bool {
	return filesReady(filepath.Join(dir, "lib"), runtimeFiles())
}

func (m *Manager) engineReady() bool {
	return engineReady(filepath.Join(m.root, m.engine.name))
}

func (v voice) ready(dir string) bool {
	return filesReady(dir, []string{v.model, "tokens.txt", "espeak-ng-data/phontab"})
}

func (m *Manager) voiceReady(v voice) bool {
	return v.ready(filepath.Join(m.root, v.name))
}

func (m *Manager) State() State {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.stateLocked()
}

func (m *Manager) stateLocked() State {
	state := State{Failed: m.failed}
	selected, _ := os.ReadFile(filepath.Join(m.root, "selected"))
	runtimeReady := m.engineReady()
	for _, v := range catalog {
		entry := voiceState{ID: v.name, Name: v.label, Language: v.language, Size: v.size, PackageSize: v.size, Installed: runtimeReady && m.voiceReady(v)}
		if active := m.active; active != nil && active.id == v.name {
			entry.Downloading, entry.Size, entry.Transferred = true, active.size, active.done.Load()
		}
		if entry.Installed && (state.Selected == "" || string(selected) == v.name) {
			state.Selected = v.name
		}
		state.Voices = append(state.Voices, entry)
	}
	return state
}

func (m *Manager) Action(action, id string) State {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, v := range catalog {
		if id != v.name {
			continue
		}
		switch action {
		case "download":
			if m.active == nil && (!m.engineReady() || !m.voiceReady(v)) {
				m.start(v)
			}
		case "cancel":
			if m.active != nil && m.active.id == id {
				m.active.cancel()
				m.active, m.failed = nil, false
			}
		case "remove":
			if m.active == nil || m.active.id != id {
				m.failed = m.removeVoice(id) != nil
				if !m.failed {
					m.rememberSelection(m.stateLocked().Selected)
				}
			}
		case "select":
			if m.engineReady() && m.voiceReady(v) {
				m.rememberSelection(id)
			}
		}
		break
	}
	return m.stateLocked()
}

// Unpublish the pack in one rename. On Windows an open native file may
// prevent the rename, so keep the entire usable pack visible on failure.
func (m *Manager) removeVoice(id string) error {
	stage, err := os.MkdirTemp(m.root, ".remove-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	err = os.Rename(filepath.Join(m.root, id), filepath.Join(stage, id))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

func (m *Manager) rememberSelection(id string) {
	if id != "" {
		m.failed = os.WriteFile(filepath.Join(m.root, "selected"), []byte(id), 0o600) != nil
	}
}

func (m *Manager) start(v voice) {
	runtimeReady, voiceReady := m.engineReady(), m.voiceReady(v)
	ctx, cancel := context.WithTimeout(m.ctx, 20*time.Minute)
	d := &download{id: v.name, cancel: cancel, size: v.size}
	if !runtimeReady {
		d.size += m.engine.size
	}
	m.active, m.failed = d, false
	go func() {
		defer cancel()
		err := m.download(ctx, d, v, runtimeReady, voiceReady)
		m.mu.Lock()
		defer m.mu.Unlock()
		if m.active == d {
			m.active, m.failed = nil, err != nil && !errors.Is(ctx.Err(), context.Canceled)
		}
	}()
}

func (m *Manager) download(ctx context.Context, d *download, v voice, runtimeReady, voiceReady bool) error {
	if err := os.MkdirAll(m.root, 0o700); err != nil {
		return err
	}
	var offset int64
	if !runtimeReady {
		files := runtimeFiles()
		err := install(ctx, m.root, runtimeBase, m.engine, func(path string) bool {
			name, ok := strings.CutPrefix(path, "lib/")
			return ok && slices.Contains(files, name)
		}, engineReady, d.done.Store, func(source string) error {
			return m.commitInstall(ctx, source, m.engine.name, engineReady, voiceReady)
		})
		if err != nil {
			return err
		}
		offset = m.engine.size
	}
	if voiceReady {
		return nil
	}
	return install(ctx, m.root, voiceBase, v.asset, func(path string) bool {
		return path == v.model || path == "tokens.txt" || strings.HasPrefix(path, "espeak-ng-data/")
	}, v.ready, func(n int64) { d.done.Store(offset + n) }, func(source string) error {
		return m.commitInstall(ctx, source, v.name, v.ready, true)
	})
}

// Cancel and publication share the same lock. A committed runtime can be reused
// even if the subsequent voice install is cancelled.
func (m *Manager) commitInstall(ctx context.Context, source, name string, ready func(string) bool, complete bool) error {
	dest := filepath.Join(m.root, name)
	m.mu.Lock()
	defer m.mu.Unlock()
	chooseDefault := complete && m.stateLocked().Selected == ""
	if err := ctx.Err(); err != nil {
		return err
	}
	// Another window may have installed the same verified archive.
	if err := os.Rename(source, dest); err != nil && !ready(dest) {
		return err
	}
	if complete {
		m.active, m.failed = nil, false
		if chooseDefault {
			m.rememberSelection(m.stateLocked().Selected)
		}
	}
	return nil
}

// Synthesize writes to a private temporary file before sending a successful
// response. A crash or cancellation cannot return half a waveform.
func (m *Manager) Synthesize(ctx context.Context, text, voiceID string) (*os.File, error) {
	text = strings.TrimSpace(strings.ReplaceAll(text, "\x00", ""))
	if len(text) == 0 || len(text) > MaxTextBytes {
		return nil, errors.New("invalid speech text")
	}
	select {
	case m.synthSlot <- struct{}{}:
		defer func() { <-m.synthSlot }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	if voiceID == "" {
		voiceID = m.State().Selected
	}
	for _, v := range catalog {
		if voiceID != v.name || !m.engineReady() || !m.voiceReady(v) {
			continue
		}
		file, err := os.CreateTemp(m.root, ".speech-*.wav")
		if err != nil {
			return nil, err
		}
		cmd := exec.CommandContext(ctx, m.executable, "speech-synth", filepath.Join(m.root, m.engine.name, "lib"), v.model)
		cmd.Dir = filepath.Join(m.root, v.name)
		cmd.Stdin, cmd.Stdout = strings.NewReader(text), file
		platform.HideConsole(cmd)
		if err = cmd.Run(); err == nil {
			_, err = file.Seek(0, 0)
		}
		if err != nil {
			RemoveAudio(file)
			return nil, err
		}
		return file, nil
	}
	return nil, errors.New("install a speech voice first")
}

func RemoveAudio(file *os.File) {
	_ = file.Close()
	_ = os.Remove(file.Name())
}

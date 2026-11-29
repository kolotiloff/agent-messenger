package speech

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestMain(m *testing.M) {
	if len(os.Args) == 4 && os.Args[1] == "speech-synth" {
		_, err := fmt.Fprint(os.Stdout, os.Args[3])
		if err != nil {
			os.Exit(1)
		}
		return
	}
	os.Exit(m.Run())
}

func writeTestFiles(t *testing.T, dir string, names ...string) {
	t.Helper()
	for _, name := range names {
		path := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("fixture"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func TestSynthesizeUsesRequestedVoiceBeforeSelectionIsSaved(t *testing.T) {
	m := Manager{root: t.TempDir(), engine: asset{name: "runtime"}, synthSlot: make(chan struct{}, 1)}
	var err error
	m.executable, err = os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	writeTestFiles(t, filepath.Join(m.root, m.engine.name, "lib"), runtimeFiles()...)
	first, second := catalog[0], catalog[1]
	for _, v := range []voice{first, second} {
		writeTestFiles(t, filepath.Join(m.root, v.name), v.model, "tokens.txt", "espeak-ng-data/phontab")
	}
	m.Action("select", first.name)
	for _, tc := range []struct{ requested, want string }{{second.name, second.model}, {"", first.model}} {
		audio, err := m.Synthesize(context.Background(), "Example", tc.requested)
		if err != nil {
			t.Fatal(err)
		}
		got, err := io.ReadAll(audio)
		RemoveAudio(audio)
		if err != nil || string(got) != tc.want {
			t.Fatalf("voice %q produced %q, %v; want %q", tc.requested, got, err, tc.want)
		}
	}
	if audio, err := m.Synthesize(context.Background(), "Example", catalog[2].name); err == nil {
		RemoveAudio(audio)
		t.Fatal("uninstalled explicit voice fell back to the saved voice")
	}
}

// A tiny bzip2 tar with the three required files in the Denis voice folder.
const voiceArchive = "QlpoOTFBWSZTWa3zXhcAAPd7gMmAACBBg//AEgD2699ACAgwALgMaNGgGTIaMRpoGmBjRo0AyZDRiNNA0wEUhEwpkG1NHqaDI9RtPUnavHXvGiLRgsQUy8spnRk4Dk7WzBhvIRCQMDy4ho6h+w9zOXxzg4OAhgwK++edFd56tvzBT54BATjzlRphm8g5B1C1oaQ6b+aUDr6BYGc3TWWxhkFW0L67Q2JiE4qyu261+rXde4uDJnQLm+zF6TbovbrnHmEgq5Vi7s7poh/i7kinChIVvmvC4A=="

func TestCancelBeforeVerifiedVoiceIsPublished(t *testing.T) {
	archive, err := base64.StdEncoding.DecodeString(voiceArchive)
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(archive)
	}))
	defer server.Close()
	v := catalog[0]
	a := asset{name: v.name, size: int64(len(archive)), hash: fmt.Sprintf("%x", sha256.Sum256(archive))}
	for _, reason := range []string{"cancel button", "window shutdown", "commit before cancel"} {
		t.Run(reason, func(t *testing.T) {
			m := Manager{root: t.TempDir(), engine: asset{name: "runtime"}}
			writeTestFiles(t, filepath.Join(m.root, m.engine.name, "lib"), runtimeFiles()...)
			installVoice := func(afterVerify func()) error {
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				m.active = &download{id: v.name, cancel: cancel}
				return install(ctx, m.root, server.URL+"/", a, func(string) bool { return true }, func(stage string) bool {
					ok := v.ready(stage)
					switch reason {
					case "cancel button":
						if afterVerify != nil {
							afterVerify()
						}
					case "window shutdown":
						if afterVerify != nil {
							cancel()
						}
					}
					return ok
				}, func(int64) {}, func(stage string) error {
					return m.commitInstall(ctx, stage, a.name, v.ready, true)
				})
			}
			cancel := func() {
				state := m.Action("cancel", v.name)
				if state.Voices[0].Downloading || state.Failed {
					t.Fatalf("cancel returned active transfer or error: %+v", state)
				}
			}
			err := installVoice(cancel)
			if reason == "commit before cancel" {
				if err != nil {
					t.Fatal(err)
				}
				cancel()
			} else {
				if !errors.Is(err, context.Canceled) || m.voiceReady(v) {
					t.Fatalf("late cancellation left install visible: %v", err)
				}
				entries, err := filepath.Glob(filepath.Join(m.root, ".install-*"))
				if err != nil || len(entries) != 0 {
					t.Fatalf("staging left after cancellation: %v, %v", entries, err)
				}
				if err := installVoice(nil); err != nil {
					t.Fatalf("retry could not install: %v", err)
				}
			}
			if state := m.State(); !state.Voices[0].Installed || state.Voices[0].Downloading || state.Selected != v.name {
				t.Fatalf("successful install was not committed: %+v", state)
			}
		})
	}
}

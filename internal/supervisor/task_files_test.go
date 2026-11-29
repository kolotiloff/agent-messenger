package supervisor

import (
	"bytes"
	"context"
	"image"
	"image/jpeg"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/kolotiloff/agent-messenger/internal/control"
	"github.com/kolotiloff/agent-messenger/internal/core"
)

func TestTaskFilesUseExecutorProject(t *testing.T) {
	h := newTaskHarness(t, "silent", nil)
	defer h.stop()
	id := h.startTask("report-file", "claude", "Review a document")
	docs := filepath.Join(h.folder, "Docs")
	if err := os.Mkdir(docs, 0o700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(docs, "Plan.md")
	if err := os.WriteFile(path, []byte("# Plan\n\nHello\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	read := func(id, path string) control.Response {
		t.Helper()
		got, err := control.Call(h.root, control.Request{Cmd: "task-file", MessageID: id, Workspace: path, Action: "preview"})
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	for _, name := range []string{"Docs/Plan.md", path} {
		got := read(id, name)
		if !got.OK || !strings.Contains(string(got.Overview), `"format":"markdown"`) || !strings.Contains(string(got.Overview), "Hello") {
			t.Fatalf("wanted a scoped Markdown preview for %q, got %s (%s)", name, got.Overview, got.Error)
		}
	}
	if got := read("wrong-task", path); got.OK {
		t.Fatal("unrecognized task got a preview")
	}
	other := t.TempDir()
	if err := h.st.SetProjectFolder("Game", other); err != nil {
		t.Fatal(err)
	}
	if got := read(id, path); got.OK {
		t.Fatal("stale task folder accessed after moving project")
	}
}

func TestReadTaskFileScopesAndBounds(t *testing.T) {
	ctx := context.Background()
	folder := t.TempDir()
	root := filepath.Join(folder, "project")
	other := filepath.Join(folder, "outside")
	for _, dir := range []string{root, other} {
		if err := os.Mkdir(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	private := filepath.Join(other, "private.md")
	if err := os.WriteFile(private, []byte("outside"), 0o600); err != nil {
		t.Fatal(err)
	}
	native := filepath.Join(root, "binary.bin")
	if err := os.WriteFile(native, []byte{1, 0, 255}, 0o600); err != nil {
		t.Fatal(err)
	}
	view, err := readTaskFile(ctx, root, "binary.bin", "preview")
	if err != nil || view.Format != "" || view.Text != "" || !view.CanSave {
		t.Fatalf("unexpected binary preview %+v, %v", view, err)
	}
	view, err = readTaskFile(ctx, root, "binary.bin", "download")
	if err != nil || len(view.Data) != 3 || view.Data[2] != 255 {
		t.Fatalf("unexpected binary download %+v, %v", view, err)
	}
	large := filepath.Join(root, "large.txt")
	if err := os.WriteFile(large, make([]byte, maxTaskFileBytes+1), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := readTaskFile(ctx, root, "large.txt", "download"); err == nil {
		t.Fatal("oversized file accepted")
	}
	blocked := []string{"../outside/private.md", private, "."}
	link := filepath.Join(root, "elsewhere")
	if err := os.Symlink(other, link); err == nil {
		blocked = append(blocked, "elsewhere/private.md")
	}
	for _, path := range blocked {
		if _, err := readTaskFile(ctx, root, path, "preview"); err == nil {
			t.Errorf("file escaped its project: %q", path)
		}
	}
}

func TestMissingTaskFilesUsesRegisteredLocalCopy(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "README.md"), []byte("local"), 0600); err != nil {
		t.Fatal(err)
	}
	missing := `d:\projects\game\Docs\Notes.md`
	paths := []string{missing, "README.md", `D:\Projects\Other\README.md`, "../not-in-project.md"}
	if err := os.Symlink(t.TempDir(), filepath.Join(root, "elsewhere")); err == nil {
		paths = append(paths, "elsewhere/outside.md")
	}
	if got := MissingTaskFiles(`D:\Projects\Game`, root, true, paths); !slices.Equal(got, []string{missing}) {
		t.Fatalf("missing files = %q", got)
	}
	if got := MissingTaskFiles(root, root, false, []string{"README.md", "missing.md"}); !slices.Equal(got, []string{"missing.md"}) {
		t.Fatalf("missing local files = %q", got)
	}
	if got := MissingTaskFiles(`D:\Projects\Game`, filepath.Join(root, "unknown"), true, paths); len(got) != 0 {
		t.Fatalf("unknown folder reported as missing files = %q", got)
	}
}

func TestTaskFileImagePreview(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	var jpegData bytes.Buffer
	if err := jpeg.Encode(&jpegData, image.NewRGBA(image.Rect(0, 0, 2, 2)), nil); err != nil {
		t.Fatal(err)
	}
	name := "Preview.JPG"
	full := filepath.Join(root, name)
	for _, size := range []int{jpegData.Len(), maxTaskFileBytes + 1, core.MaxTaskImage + 1} {
		data := make([]byte, size)
		copy(data, jpegData.Bytes())
		if err := os.WriteFile(full, data, 0o600); err != nil {
			t.Fatal(err)
		}
		view, err := ReadTaskFileForProject(ctx, root, root, false, name, "preview")
		if err != nil {
			t.Fatal(err)
		}
		if size > core.MaxTaskImage {
			if view.Format != "" || len(view.Data) != 0 {
				t.Fatal("oversized image was read")
			}
			continue
		}
		if view.Format != "image" || view.MediaType != "image/jpeg" || !bytes.Equal(view.Data, data) ||
			view.CanSave != (size <= maxTaskFileBytes) || view.CanEdit || view.LocalCopy {
			t.Fatalf("unexpected preview for %d bytes", size)
		}
	}
	if err := os.WriteFile(full, []byte{1, 0, 255}, 0o600); err != nil {
		t.Fatal(err)
	}
	view, err := ReadTaskFileForProject(ctx, root, root, false, name, "preview")
	if err != nil || view.Format != "" || len(view.Data) != 0 {
		t.Fatal("image extension was accepted without image content")
	}
}

func TestTaskFileHTMLPreviewEmbedsOnlyProjectMedia(t *testing.T) {
	parent := t.TempDir()
	root := filepath.Join(parent, "project")
	if err := os.MkdirAll(filepath.Join(root, "docs"), 0o700); err != nil {
		t.Fatal(err)
	}
	media := []byte("wOF2fixture")
	const source = `<!doctype html><style>
		a { background: url("../texture.png") }
		@font-face { src: url('../font.woff2') }
		b { background: url("../../outside.png") }
		c { background: url("https://example.invalid/remote.png") }
		d { background: url('../wrong.png') }
		e { filter: url(#filter) }
	</style><button>Preview</button>`
	png := []byte("\x89PNG\r\n\x1a\nfixture")
	for path, data := range map[string][]byte{
		filepath.Join(root, "docs", "Demo.HTM"): []byte(source),
		filepath.Join(root, "texture.png"):      png,
		filepath.Join(root, "font.woff2"):       media,
		filepath.Join(root, "wrong.png"):        []byte("not a PNG"),
		filepath.Join(parent, "outside.png"):    png,
	} {
		if err := os.WriteFile(path, data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	view, err := ReadTaskFileForProject(context.Background(), root, root, false, "docs/Demo.HTM", "preview")
	if err != nil || view.Format != "html" || view.Text != source {
		t.Fatalf("invalid HTML preview: %#v %v", view, err)
	}
	for _, expected := range []string{"data:image/png;base64,", "data:font/woff2;base64,", "../../outside.png", "https://example.invalid/remote.png", "../wrong.png", "url(#filter)"} {
		if !strings.Contains(view.HTML, expected) {
			t.Errorf("preview lost %s: %s", expected, view.HTML)
		}
	}
	if strings.Count(view.HTML, "data:image/png;base64,") != 1 {
		t.Errorf("embedded a path outside the project: %s", view.HTML)
	}
}

func TestLocalCopyPath(t *testing.T) {
	for _, test := range []struct{ folder, input, want string }{
		{`D:\Dev\Game`, `d:\dev\GAME\Docs\Plan.md`, "Docs/Plan.md"},
		{`D:\Dev\Game`, `Docs\Plan.md`, "Docs/Plan.md"},
		{"/srv/game", "/srv/game/Docs/Plan.md", "Docs/Plan.md"},
		{"/srv/game", "/srv/game-copy/Plan.md", ""},
		{"/srv/game", "../Plan.md", ""},
		{`D:\Dev\Game`, `D:\Dev\Game\..\Plan.md`, ""},
		{`D:\Dev\Game`, `D:\..\Plan.md`, ""},
		{"", "/Plan.md", ""},
	} {
		got, ok := localCopyPath(test.folder, test.input)
		if ok != (test.want != "") || (ok && got != test.want) {
			t.Errorf("localCopyPath(%q, %q) = %q, %t; want %q", test.folder, test.input, got, ok, test.want)
		}
	}
}

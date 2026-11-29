package supervisor

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"unicode/utf8"

	"github.com/kolotiloff/agent-messenger/internal/core"
)

const maxTaskFileBytes = 1 << 20

type taskFileView struct {
	Name      string `json:"name"`
	LocalCopy bool   `json:"local_copy,omitempty"`
	Path      string `json:"path"`
	Format    string `json:"format,omitempty"`
	MediaType string `json:"media_type,omitempty"`
	Text      string `json:"text,omitempty"`
	HTML      string `json:"html,omitempty"`
	Data      []byte `json:"data,omitempty"`
	CanSave   bool   `json:"can_save,omitempty"`
	CanReveal bool   `json:"can_reveal,omitempty"`
	CanEdit   bool   `json:"can_edit,omitempty"`
}

// TaskFile resolves a report reference within this computer's registered
// folder for the task's project. Remote reports can open a local copy.
func (s *Supervisor) TaskFile(ctx context.Context, id, path, action string) (any, error) {
	if id == "" || len(id) > 128 || path == "" || len(path) > 4096 || strings.ContainsAny(path, "\x00\r\n") {
		return nil, core.ErrRejected
	}
	if action != "preview" && action != "download" && action != "reveal" && action != "edit" {
		return nil, core.ErrRejected
	}
	t, err := s.store.TaskByID(id)
	if err != nil {
		return nil, core.ErrRejected
	}
	computer, err := s.store.LocalComputer()
	if err != nil {
		return nil, err
	}
	projects, err := s.store.Projects()
	if err != nil {
		return nil, err
	}
	for _, project := range projects {
		if project.Name != t.Project || project.Folder == "" {
			continue
		}
		return ReadTaskFileForProject(ctx, t.Folder, project.Folder, t.Computer != computer, path, action)
	}
	return nil, core.ErrRejected
}

// ReadTaskFileForProject uses project roots already resolved from trusted task state.
func ReadTaskFileForProject(ctx context.Context, executorFolder, localFolder string, remote bool, path, action string) (taskFileView, error) {
	root, err := taskFileRoot(executorFolder, localFolder, remote)
	if err != nil {
		return taskFileView{}, err
	}
	relative, ok := taskFilePath(root, executorFolder, path, remote)
	if !ok {
		return taskFileView{}, core.ErrRejected
	}
	view, err := readTaskFile(ctx, root, relative, action)
	view.LocalCopy = remote
	return view, err
}

// MissingTaskFiles reports only files confirmed absent inside the local project.
func MissingTaskFiles(executorFolder, localFolder string, remote bool, paths []string) []string {
	missing := make([]string, 0)
	root, err := taskFileRoot(executorFolder, localFolder, remote)
	if err != nil {
		return missing
	}
	for _, path := range paths {
		relative, ok := taskFilePath(root, executorFolder, path, remote)
		if !ok {
			continue
		}
		file, err := openTaskFile(root, relative)
		if err == nil {
			file.Close()
		} else if errors.Is(err, os.ErrNotExist) {
			missing = append(missing, path)
		}
	}
	return missing
}

func taskFileRoot(executorFolder, localFolder string, remote bool) (string, error) {
	root, err := filepath.EvalSymlinks(localFolder)
	if err != nil || !filepath.IsAbs(root) {
		return "", core.ErrRejected
	}
	if !remote {
		taskRoot, err := filepath.EvalSymlinks(executorFolder)
		if err != nil || taskRoot != root {
			return "", core.ErrRejected
		}
	}
	return root, nil
}

func taskFilePath(root, executorFolder, path string, remote bool) (string, bool) {
	if path == "" || len(path) > 4096 || strings.ContainsAny(path, "\x00\r\n") {
		return "", false
	}
	if remote {
		path, ok := localCopyPath(executorFolder, path)
		return filepath.FromSlash(path), ok
	}
	if filepath.IsAbs(path) {
		var err error
		path, err = filepath.Rel(root, path)
		if err != nil {
			return "", false
		}
	}
	path = filepath.FromSlash(path)
	return path, filepath.IsLocal(path) && path != "." && !strings.Contains(path, ":")
}

// An absolute reference must belong to the executor's recorded folder.
// Compare Windows components case-insensitively even on other hosts.
func localCopyPath(executorFolder, reference string) (string, bool) {
	normalize := func(value string) string {
		return path.Clean(strings.ReplaceAll(value, "\\", "/"))
	}
	windowsDrive := func(value string) bool {
		return len(value) >= 2 && value[1] == ':'
	}
	root, file := normalize(executorFolder), normalize(reference)
	if path.IsAbs(file) || windowsDrive(reference) {
		if !path.IsAbs(root) && (!windowsDrive(root) || len(root) < 3 || root[2] != '/') {
			return "", false
		}
		if windowsDrive(reference) && (!windowsDrive(file) || len(file) < 3 || file[2] != '/') {
			return "", false
		}
		parts, base := strings.Split(file, "/"), strings.Split(strings.TrimSuffix(root, "/"), "/")
		if len(parts) <= len(base) {
			return "", false
		}
		for i, component := range base {
			if component != parts[i] && !(windowsDrive(root) && strings.EqualFold(component, parts[i])) {
				return "", false
			}
		}
		file = strings.Join(parts[len(base):], "/")
	}
	return file, filepath.IsLocal(filepath.FromSlash(file)) && file != "." && !strings.Contains(file, ":")
}

func readTaskFile(ctx context.Context, root, path, action string) (taskFileView, error) {
	path, ok := taskFilePath(root, root, path, false)
	if !ok {
		return taskFileView{}, core.ErrRejected
	}
	full := filepath.Join(root, path)
	info, err := os.Lstat(full)
	if err != nil || !info.Mode().IsRegular() {
		return taskFileView{}, core.ErrRejected
	}
	file, err := openTaskFile(root, path)
	if err != nil {
		return taskFileView{}, core.ErrRejected
	}
	defer file.Close()
	opened, err := file.Stat()
	if err != nil || !opened.Mode().IsRegular() || !os.SameFile(info, opened) {
		return taskFileView{}, core.ErrRejected
	}

	view := taskFileView{Name: filepath.Base(path), Path: full, CanSave: opened.Size() <= maxTaskFileBytes}
	view.CanReveal = runtime.GOOS == "darwin" || runtime.GOOS == "windows" || (runtime.GOOS == "linux" && commandAvailable("xdg-open"))
	if action == "reveal" && view.CanReveal {
		return view, revealTaskFile(ctx, full)
	}
	if action == "reveal" || (!view.CanSave && action != "preview") {
		return taskFileView{}, core.ErrRejected
	}
	limit := int64(maxTaskFileBytes)
	var content io.Reader = file
	imageType := ""
	if action == "preview" && opened.Size() <= core.MaxTaskImage {
		reader := bufio.NewReader(file)
		prefix, _ := reader.Peek(512)
		content = reader
		if kind := http.DetectContentType(prefix); core.TaskImageTypes[kind] {
			imageType = kind
			limit = core.MaxTaskImage
		}
	}
	if opened.Size() > limit {
		return view, nil
	}
	src, err := io.ReadAll(io.LimitReader(content, limit+1))
	if err != nil {
		return taskFileView{}, core.ErrRejected
	}
	view.CanSave = len(src) <= maxTaskFileBytes
	if int64(len(src)) > limit {
		if action == "preview" {
			return view, nil
		}
		return taskFileView{}, core.ErrRejected
	}
	if action == "download" {
		view.Data = src
		return view, nil
	}
	if imageType != "" && http.DetectContentType(src) == imageType {
		view.Format, view.MediaType, view.Data = "image", imageType, src
		return view, nil
	}
	if !view.CanSave {
		return view, nil
	}
	if utf8.Valid(src) && !bytes.ContainsRune(src, 0) {
		view.Format, view.Text = "text", strings.TrimPrefix(string(src), "\ufeff")
		switch strings.ToLower(filepath.Ext(path)) {
		case ".md", ".markdown", ".mdown":
			view.Format = "markdown"
		case ".html", ".htm":
			view.Format = "html"
			view.HTML = inlineTaskHTMLAssets(ctx, root, path, view.Text)
		}
		view.CanEdit = runtime.GOOS == "darwin"
	}
	if action == "edit" {
		if !view.CanEdit {
			return taskFileView{}, core.ErrRejected
		}
		return view, exec.CommandContext(ctx, "/usr/bin/open", "-t", full).Run()
	}
	return view, nil
}

func commandAvailable(name string) bool {
	_, err := exec.LookPath(name)
	return err == nil
}

func revealTaskFile(ctx context.Context, path string) error {
	switch runtime.GOOS {
	case "darwin":
		return exec.CommandContext(ctx, "/usr/bin/open", "-R", path).Run()
	case "windows":
		return exec.CommandContext(ctx, "explorer.exe", filepath.Dir(path)).Run()
	case "linux":
		return exec.CommandContext(ctx, "xdg-open", filepath.Dir(path)).Run()
	default:
		return fmt.Errorf("%w: file manager unavailable", core.ErrRejected)
	}
}

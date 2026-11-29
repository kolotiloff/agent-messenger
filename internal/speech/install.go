package speech

import (
	"archive/tar"
	"compress/bzip2"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

type transferWriter struct {
	report func(int64)
	bytes  int64
}

func (p *transferWriter) Write(data []byte) (int, error) {
	p.bytes += int64(len(data))
	p.report(p.bytes)
	return len(data), nil
}

// Stage beside the destination so a verified, complete installation becomes
// visible in one rename. Only allow the files the engine actually needs.
func install(ctx context.Context, root, base string, a asset, keep func(string) bool, ready func(string) bool, report func(int64)) error {
	stage, err := os.MkdirTemp(root, ".install-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	file, err := os.CreateTemp(stage, "archive-")
	if err != nil {
		return err
	}
	defer file.Close()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+a.name+".tar.bz2", nil)
	if err != nil {
		return err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK || res.ContentLength >= 0 && res.ContentLength != a.size {
		return fmt.Errorf("unexpected speech download response: %d", res.StatusCode)
	}
	hash := sha256.New()
	n, err := io.Copy(io.MultiWriter(file, hash, &transferWriter{report: report}), io.LimitReader(res.Body, a.size+1))
	if err != nil {
		return err
	}
	if n != a.size || hex.EncodeToString(hash.Sum(nil)) != a.hash {
		return errors.New("speech archive failed verification")
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return err
	}
	dest := filepath.Join(stage, "content")
	if err := unpack(ctx, tar.NewReader(bzip2.NewReader(file)), a.name, dest, keep); err != nil {
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if !ready(dest) {
		return errors.New("speech archive is missing required files")
	}
	if ready(filepath.Join(root, a.name)) {
		// Another window may have installed the same verified archive.
		return nil
	}
	return os.Rename(dest, filepath.Join(root, a.name))
}

func unpack(ctx context.Context, archive *tar.Reader, prefix, dest string, keep func(string) bool) error {
	if err := os.Mkdir(dest, 0o700); err != nil {
		return err
	}
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		entry, err := archive.Next()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		name, matches := strings.CutPrefix(entry.Name, prefix+"/")
		if !matches || entry.Typeflag != tar.TypeReg || name != path.Clean(name) ||
			!filepath.IsLocal(filepath.FromSlash(name)) || strings.ContainsAny(name, "\\:") || !keep(name) {
			continue
		}
		target := filepath.Join(dest, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
			return err
		}
		out, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if err != nil {
			return err
		}
		_, err = io.Copy(out, archive)
		if closeErr := out.Close(); err == nil {
			err = closeErr
		}
		if err != nil {
			return err
		}
	}
}

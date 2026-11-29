package supervisor

import (
	"bytes"
	"context"
	"encoding/base64"
	"net/http"
	"net/url"
	"path/filepath"
	"regexp"
	"strings"
)

var (
	taskHTMLStyle = regexp.MustCompile(`(?is)(<style\b[^>]*>)(.*?)(</style\s*>)`)
	taskCSSURL    = regexp.MustCompile(`(?i)\burl\(\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s()'"<>]+))\s*\)`)
)

// Inline ordinary media in CSS before the sandbox receives the document. The
// sandbox never gets a URL or authorization that can read the project.
func inlineTaskHTMLAssets(ctx context.Context, root, documentPath, text string) string {
	remaining := 2 << 20
	outputRemaining := base64.StdEncoding.EncodedLen(remaining)
	const maxAssets = 16
	cache := make(map[string]string)
	inlined := taskHTMLStyle.ReplaceAllStringFunc(text, func(style string) string {
		parts := taskHTMLStyle.FindStringSubmatch(style)
		css := taskCSSURL.ReplaceAllStringFunc(parts[2], func(raw string) string {
			parts := taskCSSURL.FindStringSubmatch(raw)
			ref := parts[1] + parts[2] + parts[3]
			asset, err := url.Parse(ref)
			if err != nil || asset.IsAbs() || asset.Host != "" || asset.Opaque != "" ||
				asset.Path == "" || strings.HasPrefix(asset.Path, "/") || strings.ContainsAny(asset.Path, "\\:\x00\r\n") {
				return raw
			}
			path := filepath.Join(filepath.Dir(documentPath), filepath.FromSlash(asset.Path))
			if !filepath.IsLocal(path) {
				return raw
			}
			embedded, known := cache[path]
			if !known {
				if len(cache) >= maxAssets || remaining <= 0 || ctx.Err() != nil {
					return raw
				}
				cache[path] = ""
				view, err := readTaskFile(ctx, root, path, "download")
				if err != nil || len(view.Data) == 0 || len(view.Data) > remaining {
					return raw
				}
				media := taskHTMLAssetType(path, view.Data)
				if media == "" {
					return raw
				}
				remaining -= len(view.Data)
				embedded = "data:" + media + ";base64," + base64.StdEncoding.EncodeToString(view.Data)
				cache[path] = embedded
			}
			if embedded == "" {
				return raw
			}
			if len(embedded) > outputRemaining {
				return raw
			}
			outputRemaining -= len(embedded)
			return "url(\"" + embedded + "\")"
		})
		return parts[1] + css + parts[3]
	})
	if inlined == text {
		return ""
	}
	return inlined
}

func taskHTMLAssetType(path string, data []byte) string {
	expected := map[string]string{
		".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
		".gif": "image/gif", ".webp": "image/webp",
		".ttf": "font/ttf", ".otf": "font/otf", ".woff": "font/woff", ".woff2": "font/woff2",
	}[strings.ToLower(filepath.Ext(path))]
	if expected == "" {
		return ""
	}
	if signature := map[string]string{"font/ttf": "\x00\x01\x00\x00", "font/otf": "OTTO", "font/woff": "wOFF", "font/woff2": "wOF2"}[expected]; signature != "" {
		if bytes.HasPrefix(data, []byte(signature)) {
			return expected
		}
	} else if http.DetectContentType(data) == expected {
		return expected
	}
	return ""
}

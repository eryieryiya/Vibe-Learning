package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// static 把前端文件直接从磁盘发出去（index.html、js/、css/、vendor/）。
// 这样 Go 版 8771 可以单独当整站跑，方便与 Python 版 8770 对比。
func (s *Server) staticHandler() http.Handler {
	root := s.WebDir
	if root == "" {
		root = "."
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(r.URL.Path, "/")
		if p == "" {
			p = "index.html"
		}
		clean := filepath.Clean(p)
		if strings.HasPrefix(clean, "..") || strings.Contains(clean, ":") {
			http.NotFound(w, r)
			return
		}
		full := filepath.Join(root, clean)
		b, err := os.ReadFile(full)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		switch strings.ToLower(filepath.Ext(full)) {
		case ".html":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Content-Security-Policy", pageCSP)
		case ".js":
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		case ".css":
			w.Header().Set("Content-Type", "text/css; charset=utf-8")
		case ".json":
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
		case ".svg":
			w.Header().Set("Content-Type", "image/svg+xml")
		case ".png":
			w.Header().Set("Content-Type", "image/png")
		case ".woff2":
			w.Header().Set("Content-Type", "font/woff2")
		case ".woff":
			w.Header().Set("Content-Type", "font/woff")
		}
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(b)
	})
}

// 让 json 包不报 unused
var _ = json.Marshal

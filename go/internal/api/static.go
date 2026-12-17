package api

import (
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// 静态服务的分工：
//
//	/            → web/dist（React 产物）；找不到文件就回退 dist/index.html，SPA 深链可直接打开
//	/legacy/...  → 仓库根的旧前端（index.html + js/ + css/ + vendor/），HTML 里的绝对资源路径改写成 /legacy/...
//	/usage       → 仓库根的 USAGE.md
//	/api/...     → 没注册上的路径直接 404 JSON，不进 SPA 回退
//
// web/dist 不存在或里面没有 index.html 时，根路径整体退回旧行为（仓库根当静态根、缺文件 404），
// 保证迁移期服务不中断。dist 是否可用每次请求都重新判断，目录什么时候落地都能自动接上。

func (s *Server) staticHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if p == "/api" || strings.HasPrefix(p, "/api/") {
			// 未注册的 API 路径不能掉进 SPA 回退，否则前端会把 HTML 当 JSON 解析。
			writeJSON(w, http.StatusNotFound, map[string]any{
				"error": "not_found", "message": "未知的 API 路径"})
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			writeJSON(w, http.StatusMethodNotAllowed, map[string]any{
				"error": "method_not_allowed", "message": "静态资源只接受 GET / HEAD"})
			return
		}
		switch {
		case p == "/legacy" || strings.HasPrefix(p, "/legacy/"):
			s.serveLegacy(w, r)
		case p == "/usage" || p == "/usage/":
			s.serveUsage(w, r)
		default:
			s.serveApp(w, r)
		}
	})
}

// webRoot：旧前端所在的仓库根。
func (s *Server) webRoot() string {
	if s.WebDir != "" {
		return s.WebDir
	}
	return "."
}

// distReady：dist 可用的判据是「目录里有 index.html」。
func (s *Server) distReady() bool {
	if s.DistDir == "" {
		return false
	}
	fi, err := os.Stat(filepath.Join(s.DistDir, "index.html"))
	return err == nil && !fi.IsDir()
}

// serveApp：根路径。优先 web/dist，缺失时退回仓库根的旧静态行为。
func (s *Server) serveApp(w http.ResponseWriter, r *http.Request) {
	rel, ok := cleanRel(r.URL.Path)
	if !ok {
		http.NotFound(w, r)
		return
	}
	if rel == "" {
		rel = "index.html"
	}
	if s.distReady() {
		if b, ok := readRegular(filepath.Join(s.DistDir, filepath.FromSlash(rel))); ok {
			serveBytes(w, r, rel, b, isHashedAsset(rel))
			return
		}
		// 要具体文件却拿不到时不要回退 HTML：缺失的 JS/CSS 拿到 HTML 只会报
		// "Unexpected token '<'"，还会被 immutable 缓存住，坏掉的构建很难排查。
		if looksLikeAsset(rel) {
			http.NotFound(w, r)
			return
		}
		b, ok := readRegular(filepath.Join(s.DistDir, "index.html"))
		if !ok {
			http.NotFound(w, r)
			return
		}
		serveBytes(w, r, "index.html", b, false)
		return
	}
	b, ok := readRegular(filepath.Join(s.webRoot(), filepath.FromSlash(rel)))
	if !ok {
		http.NotFound(w, r)
		return
	}
	serveBytes(w, r, rel, b, false)
}

// legacyAssetRe：只改写 index.html 里的静态资源引用；/api/... 与 /usage 原样保留。
var legacyAssetRe = regexp.MustCompile(`(?i)\b(href|src)\s*=\s*(["'])/(vendor|css|js)/`)

// serveLegacy：/legacy 与 /legacy/ 给改写后的旧页面，其余按 js/、css/、vendor/ 三类从仓库根取。
func (s *Server) serveLegacy(w http.ResponseWriter, r *http.Request) {
	root := s.webRoot()
	rest := strings.TrimPrefix(r.URL.Path, "/legacy")
	if rest == "" || rest == "/" || rest == "/index.html" {
		b, ok := readRegular(filepath.Join(root, "index.html"))
		if !ok {
			http.NotFound(w, r)
			return
		}
		html := legacyAssetRe.ReplaceAll(b, []byte(`${1}=${2}/legacy/${3}/`))
		serveBytes(w, r, "index.html", html, false)
		return
	}
	rel, ok := cleanRel(rest)
	if !ok {
		http.NotFound(w, r)
		return
	}
	switch {
	case isUnder(rel, "js"), isUnder(rel, "css"), isUnder(rel, "vendor"):
		b, ok := readRegular(filepath.Join(root, filepath.FromSlash(rel)))
		if !ok {
			http.NotFound(w, r)
			return
		}
		serveBytes(w, r, rel, b, false)
	default:
		http.NotFound(w, r)
	}
}

// serveUsage：旧页面顶栏的「用法」链接。
func (s *Server) serveUsage(w http.ResponseWriter, r *http.Request) {
	b, ok := readRegular(filepath.Join(s.webRoot(), "USAGE.md"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	serveBytes(w, r, "USAGE.md", b, false)
}

// cleanRel：URL 路径 → 相对根目录的干净路径。穿越、盘符、绝对路径一律拒绝。
func cleanRel(p string) (string, bool) {
	clean := filepath.Clean(strings.TrimPrefix(p, "/"))
	if clean == "." {
		clean = ""
	}
	if strings.HasPrefix(clean, "..") || strings.Contains(clean, ":") || filepath.IsAbs(clean) {
		return "", false
	}
	return filepath.ToSlash(clean), true
}

// readRegular：只认普通文件，目录与读失败都当不存在。
func readRegular(path string) ([]byte, bool) {
	fi, err := os.Stat(path)
	if err != nil || fi.IsDir() {
		return nil, false
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, false
	}
	return b, true
}

func isUnder(rel, dir string) bool {
	return rel == dir || strings.HasPrefix(rel, dir+"/")
}

// isHashedAsset：构建产物里带哈希的资源，可以长缓存。
func isHashedAsset(rel string) bool {
	return isUnder(rel, "assets")
}

// looksLikeAsset：路径是在要一个具体文件，需要与 SPA 路由区分。
func looksLikeAsset(rel string) bool {
	if isHashedAsset(rel) {
		return true
	}
	switch strings.ToLower(filepath.Ext(rel)) {
	case ".js", ".mjs", ".css", ".map", ".json", ".webmanifest", ".svg", ".png", ".jpg", ".jpeg",
		".gif", ".webp", ".avif", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".wasm", ".xml", ".txt", ".md":
		return true
	}
	return false
}

// serveBytes：统一发响应头（内容类型、缓存、HTML 的 CSP）；HEAD 只发头不发体。
func serveBytes(w http.ResponseWriter, r *http.Request, name string, b []byte, immutable bool) {
	h := w.Header()
	ct := contentTypeFor(name)
	h.Set("Content-Type", ct)
	if strings.HasPrefix(ct, "text/html") {
		h.Set("Content-Security-Policy", pageCSP)
	}
	if immutable {
		h.Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		h.Set("Cache-Control", "no-store")
	}
	h.Set("Content-Length", strconv.Itoa(len(b)))
	if r.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}
	_, _ = w.Write(b)
}

func contentTypeFor(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".html", ".htm":
		return "text/html; charset=utf-8"
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".json", ".map":
		return "application/json; charset=utf-8"
	case ".webmanifest":
		return "application/manifest+json; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".gif":
		return "image/gif"
	case ".webp":
		return "image/webp"
	case ".avif":
		return "image/avif"
	case ".ico":
		return "image/x-icon"
	case ".woff2":
		return "font/woff2"
	case ".woff":
		return "font/woff"
	case ".ttf":
		return "font/ttf"
	case ".otf":
		return "font/otf"
	case ".wasm":
		return "application/wasm"
	case ".md":
		return "text/markdown; charset=utf-8"
	case ".txt":
		return "text/plain; charset=utf-8"
	case ".xml":
		return "application/xml; charset=utf-8"
	default:
		// 配了 nosniff，未知类型不做嗅探，直接当二进制。
		return "application/octet-stream"
	}
}

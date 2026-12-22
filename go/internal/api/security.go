package api

import (
	"net/http"
	"net/url"
	"strings"
)

// 请求闸门。服务只监听回环，但本机端口对所有网页可见，跨站请求能定向消耗模型额度。
// 规则与 server.py 的 do_POST 保持一致。

// ctIsJSON：只接受 application/json（允许带 charset）。
func ctIsJSON(ct string) bool {
	if ct == "" {
		return false
	}
	return strings.EqualFold(strings.TrimSpace(strings.SplitN(ct, ";", 2)[0]), "application/json")
}

func ctIsMultipart(ct string) bool {
	return strings.HasPrefix(strings.ToLower(strings.TrimSpace(ct)), "multipart/form-data")
}

// originOK：浏览器跨站请求必带 Origin；放行本机来源与同主机来源（线上经反向代理），命令行工具（无 Origin）放行。
func originOK(origin, host string) bool {
	if origin == "" {
		return true
	}
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	switch u.Hostname() {
	case "127.0.0.1", "localhost", "::1":
		return true
	}
	return host != "" && strings.EqualFold(u.Host, host)
}

const pageCSP = "default-src 'self'; img-src 'self' data: blob:; " +
	"style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; " +
	"connect-src 'self'; frame-ancestors 'none'"

// gate：给所有响应补安全头，并拦掉跨站写请求。
// 闸门一挡的是 text/plain 这类不触发 CORS 预检的跨站 POST；闸门二挡带外站 Origin 的请求。
func (s *Server) gate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
		default:
			ct := r.Header.Get("Content-Type")
			multipartOK := r.URL.Path == "/api/sources/upload" && ctIsMultipart(ct)
			if !ctIsJSON(ct) && !multipartOK {
				writeJSON(w, 415, map[string]any{"error": "unsupported_media_type",
					"message": "只接受 application/json"})
				return
			}
			if !originOK(r.Header.Get("Origin"), r.Host) {
				writeJSON(w, 403, map[string]any{"error": "forbidden_origin",
					"message": "跨站请求被拒绝"})
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

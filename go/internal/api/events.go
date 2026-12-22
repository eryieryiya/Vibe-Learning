package api

import "net/http"

// 事件记录：账号模式与本地模式都记录 POST 成功的行为，写入 SQLite（见 internal/db）。
// 只记“做了什么”，不记正文与口令。

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func (r *statusRecorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = 200
	}
	return r.ResponseWriter.Write(b)
}

var eventKinds = map[string]string{
	"/api/ask":        "ask",
	"/api/ask/stream": "ask",
	"/api/rebuild":    "rebuild",
	"/api/checkpoint": "checkpoint",
	"/api/reteach":    "reteach",
	"/api/lecture":    "lecture",
	"/api/review":     "review",
	"/api/import":     "import",
	"/api/clarify":    "clarify",
	"/api/course":     "course",
	"/api/project":    "",
	"/api/agent/plan": "agent",
	"/api/sources":    "source",
}

func (s *Server) recordEvent(r *http.Request, uid string) {
	if r.Method != http.MethodPost {
		return
	}
	kind := eventKinds[r.URL.Path]
	if kind == "" {
		return
	}
	s.DB.AddEvent(uid, kind, "", nil)
}

// Flush 透传，SSE 需要（statusRecorder 会包在 ResponseWriter 外层）。
func (r *statusRecorder) Flush() {
	if f, ok := r.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

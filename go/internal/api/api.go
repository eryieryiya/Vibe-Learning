// Package api 只做第一刀：读接口。写接口留到下一刀。
package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"vibepi/internal/store"
)

type Server struct {
	Store     *store.Store
	Version   string
	Model     string
	LLMBase   string
	WebDir    string
	StartedAt time.Time
}

func New(st *store.Store, version, model string) *Server {
	return &Server{Store: st, Version: version, Model: model, StartedAt: time.Now()}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", s.healthz)
	mux.HandleFunc("/api/topics", s.listTopics)
	mux.HandleFunc("/api/topic/", s.getTopic)
	mux.HandleFunc("/api/concepts", s.listConcepts)
	mux.HandleFunc("/api/concept/", s.getConcept)
	mux.HandleFunc("/api/courses", s.listCourses)
	mux.HandleFunc("/api/course/", s.getCourse)
	mux.HandleFunc("/api/stats", s.stats)
	mux.HandleFunc("/api/due", s.due)
	mux.HandleFunc("/api/review", s.review)
	mux.HandleFunc("/api/ask", s.ask)
	mux.HandleFunc("/api/settings", s.settings)   // GET + POST 同路由
	mux.HandleFunc("/api/concept/link", s.conceptLink)
	mux.HandleFunc("/api/concept/unlink", s.conceptUnlink)
	mux.HandleFunc("/api/concept/suggest", s.conceptSuggest)
	mux.HandleFunc("/api/concept/delete", s.conceptDelete)
	mux.HandleFunc("/api/node", s.nodeNote)
	mux.HandleFunc("/api/rewrite", s.rewrite)
	mux.HandleFunc("/api/export", s.export)
	mux.HandleFunc("/api/recall", s.recall)
	mux.Handle("/", s.staticHandler())
	return mux
}

func (s *Server) healthz(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{
		"ok":      true,
		"version": s.Version,
		"uptime":  int(time.Since(s.StartedAt).Seconds()),
		"topics":  s.Store.CountTopics(),
		"model":   s.Model,
		"dataDir": s.Store.Root,
		"backend": "go",
	})
}

func (s *Server) listTopics(w http.ResponseWriter, r *http.Request) {
	items, err := s.Store.ListTopics()
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"topics": items, "total": len(items)})
}

func (s *Server) getTopic(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/api/topic/")
	rec, err := s.Store.ReadTopic(id)
	if err != nil {
		status := 404
		if errors.Is(err, store.ErrBadID) {
			status = 400
		}
		writeJSON(w, status, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, rec)
}

func (s *Server) listConcepts(w http.ResponseWriter, r *http.Request) {
	items, err := s.Store.ListConcepts()
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"concepts": items})
}

func (s *Server) getConcept(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/api/concept/")
	card, rec, err := s.Store.ReadConcept(id)
	if err != nil {
		status := 404
		if errors.Is(err, store.ErrBadID) {
			status = 400
		}
		writeJSON(w, status, map[string]any{"error": err.Error()})
		return
	}
	// 与 Python 的 /api/concept/{id} 同形：概念 + 话题摘要
	topic := map[string]any{"id": nil, "spec": nil, "reviews": []any{}, "nextReviewAt": nil, "intervalDays": nil}
	if rec != nil {
		topic["id"] = rec["id"]
		topic["spec"] = rec["spec"]
		if v, ok := rec["reviews"]; ok {
			topic["reviews"] = v
		}
		if v, ok := rec["nextReviewAt"]; ok {
			topic["nextReviewAt"] = v
		}
		if v, ok := rec["intervalDays"]; ok {
			topic["intervalDays"] = v
		}
	}
	writeJSON(w, 200, map[string]any{"concept": card, "topic": topic})
}

func (s *Server) listCourses(w http.ResponseWriter, r *http.Request) {
	items, err := s.Store.ListCourses()
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"courses": items})
}

func (s *Server) getCourse(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/api/course/")
	c, err := s.Store.ReadCourse(id)
	if err != nil {
		status := 404
		if errors.Is(err, store.ErrBadID) {
			status = 400
		}
		writeJSON(w, status, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"course": s.Store.CourseView(c)})
}

func (s *Server) stats(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, s.Store.Stats())
}

func (s *Server) settings(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost || r.Method == http.MethodPut {
		s.settingsSave(w, r)
		return
	}
	writeJSON(w, 200, map[string]any{"settings": s.Store.Settings(), "defaults": s.Store.Defaults()})
}

func (s *Server) due(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{"due": s.Store.DueList()})
}

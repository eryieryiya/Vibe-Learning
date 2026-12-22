// Package api 只做第一刀：读接口。写接口留到下一刀。
package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"

	"vibe-learning/internal/db"
	"vibe-learning/internal/store"
)

type Server struct {
	Store     *store.Store
	Version   string
	Model     string
	LLMBase   string
	WebDir    string
	DistDir   string // React 产物目录（<repo>/web/dist），空或不可用时根路径退回旧页面
	StartedAt time.Time

	// 账号模式：VIBE_LEARNING_AUTH=1 时启用（游客/注册/登录、按账号隔离数据、每日生成额度）。
	// 关闭时全部请求走基础 Store，行为与旧版一致（本机单用户 / 对拍 / 旧测试）。
	AuthOn   bool
	baseRoot string
	auth     *authStore
	DB       *db.DB
	SeedDir  string
}

// AuthEnvOn 供 main 判断是否账号模式。
func AuthEnvOn() bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv("VIBE_LEARNING_AUTH")))
	return v == "1" || v == "true" || v == "on" || v == "yes"
}

func New(st *store.Store, version, model string) *Server {
	s := &Server{Store: st, Version: version, Model: model, StartedAt: time.Now()}
	s.AuthOn = AuthEnvOn()
	s.baseRoot = st.Root
	if s.AuthOn {
		s.auth = newAuthStore(st.Root)
	}
	return s
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *Server) Routes() http.Handler {
	base := http.NewServeMux()
	s.register(base)
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if p == "/metrics" {
			s.metricsHandler(w, r)
			return
		}
		if strings.HasPrefix(p, "/api/auth/") {
			s.authHandler(w, r)
			return
		}
		if !s.AuthOn {
			rec := &statusRecorder{ResponseWriter: w, status: 200}
			base.ServeHTTP(rec, r)
			if rec.status < 400 {
				s.recordEvent(r, "local")
			}
			return
		}
		if strings.HasPrefix(p, "/api/") {
			uid, ok := s.currentUID(r)
			if !ok {
				writeJSON(w, 401, map[string]any{"error": "unauthorized", "message": "请先登录或使用游客试用"})
				return
			}
			us := *s
			us.Store = s.userStore(uid)
			mux := http.NewServeMux()
			us.register(mux)
			r.Header.Set("X-VL-UID", uid)
			rec := &statusRecorder{ResponseWriter: w, status: 200}
			mux.ServeHTTP(rec, r)
			if rec.status < 400 {
				s.recordEvent(r, uid)
			}
			return
		}
		base.ServeHTTP(w, r)
	})
	return s.gate(s.metricsWrap(h))
}

func (s *Server) register(mux *http.ServeMux) {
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
	mux.HandleFunc("/api/ask/stream", s.askStream)
	mux.HandleFunc("/api/settings", s.settings) // GET + POST 同路由
	mux.HandleFunc("/api/concept/link", s.conceptLink)
	mux.HandleFunc("/api/concept/unlink", s.conceptUnlink)
	mux.HandleFunc("/api/concept/suggest", s.conceptSuggest)
	mux.HandleFunc("/api/concept/delete", s.conceptDelete)
	mux.HandleFunc("/api/node", s.nodeNote)
	mux.HandleFunc("/api/rewrite", s.rewrite)
	mux.HandleFunc("/api/export", s.export)
	mux.HandleFunc("/api/recall", s.recall)
	// 数据类：疑点、回收站、手改回滚、排期、笔记、搜索、备份
	mux.HandleFunc("/api/doubts", s.doubts)
	mux.HandleFunc("/api/doubt", s.doubtCreate)
	mux.HandleFunc("/api/doubt/update", s.doubtUpdate)
	mux.HandleFunc("/api/delete", s.deleteTopic)
	mux.HandleFunc("/api/restore", s.restore)
	mux.HandleFunc("/api/purge", s.purge)
	mux.HandleFunc("/api/trash", s.trashList)
	mux.HandleFunc("/api/edit", s.edit)
	mux.HandleFunc("/api/rollback", s.rollback)
	mux.HandleFunc("/api/edits/", s.editsGet)
	mux.HandleFunc("/api/schedule", s.schedule)
	mux.HandleFunc("/api/mynote", s.mynote)
	mux.HandleFunc("/api/search", s.search)
	mux.HandleFunc("/api/term/", s.termLookup)
	mux.HandleFunc("/api/notes/list", s.notesList)
	mux.HandleFunc("/api/backup", s.backup)
	// 第二批：标题标签、计划、质检状态、写标签、澄清
	mux.HandleFunc("/api/topic/meta", s.topicMeta)
	mux.HandleFunc("/api/plan", s.plan)
	mux.HandleFunc("/api/quality/", s.qualityGet)
	mux.HandleFunc("/api/tags", s.tags)
	mux.HandleFunc("/api/clarify", s.clarify)
	// 第三批：笔记三件套、课程绑定与解绑
	mux.HandleFunc("/api/notes/index", s.notesIndex)
	mux.HandleFunc("/api/notes/export", s.notesExport)
	mux.HandleFunc("/api/note/", s.noteGet)
	mux.HandleFunc("/api/course/link", s.courseLink)
	mux.HandleFunc("/api/unlink", s.unlink)
	// 第四批：补详解、文风重写、疑点自动核查
	mux.HandleFunc("/api/expand", s.expand)
	mux.HandleFunc("/api/restyle", s.restyle)
	mux.HandleFunc("/api/doubt/auto", s.doubtAuto)
	// 第五批：体系生成、周报、复检、批量打标
	mux.HandleFunc("/api/course", s.courseCreate)
	mux.HandleFunc("/api/course/learn", s.courseLearn)
	mux.HandleFunc("/api/report", s.report)
	mux.HandleFunc("/api/sweep", s.sweep)
	mux.HandleFunc("/api/backfill-tags", s.backfillTags)
	// 五条理念落地：闭卷重建、每页 checkpoint、按错因重讲、讲一遍
	mux.HandleFunc("/api/rebuild", s.rebuild)
	mux.HandleFunc("/api/checkpoint", s.checkpoint)
	mux.HandleFunc("/api/reteach", s.reteach)
	mux.HandleFunc("/api/lecture", s.lecture)
	// 自学时段、今天、日历订阅、举报
	mux.HandleFunc("/api/slots", s.slots)
	mux.HandleFunc("/api/today", s.today)
	mux.HandleFunc("/api/calendar.ics", s.calendarICS)
	mux.HandleFunc("/api/feedback", s.feedback)
	mux.HandleFunc("/api/import", s.importData)
	// 资料导入与出处锚点
	mux.HandleFunc("/api/sources", s.sourcesHandler)
	mux.HandleFunc("/api/sources/upload", s.sourceUploadHandler)
	mux.HandleFunc("/api/sources/", s.sourceItem)
	// 学习顾问：只读 tool-calling 循环
	mux.HandleFunc("/api/agent/plan", s.agentPlan)
	mux.HandleFunc("/api/agent/apply", s.agentApply)
	// 后台管理（需要管理员；账号模式关闭时 403）
	mux.HandleFunc("/api/admin/overview", s.adminOverview)
	mux.HandleFunc("/api/admin/users", s.adminUsers)
	mux.HandleFunc("/api/admin/reports", s.adminReports)
	mux.HandleFunc("/api/admin/audit", s.adminAudit)
	mux.HandleFunc("/api/admin/usage", s.adminUsage)
	mux.HandleFunc("/api/admin/db", s.adminDB)
	mux.HandleFunc("/api/admin/sources", s.adminSources)
	mux.HandleFunc("/api/admin/quota", s.adminQuota)
	mux.Handle("/", s.staticHandler())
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

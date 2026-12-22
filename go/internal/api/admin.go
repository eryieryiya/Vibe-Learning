package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// 后台管理接口：只在账号模式（VIBE_LEARNING_AUTH=1）且请求者是启用中的管理员时可用。
// 所有写操作都记到 data/admin-audit.jsonl；不能停用/降级/删除自己，也不能动最后一名管理员。

var auditMu sync.Mutex

func (s *Server) appendAudit(adminID, action, targetID, detail string) {
	d := auxDB(s.baseRoot)
	if d == nil {
		return
	}
	_, _ = d.Exec(`INSERT INTO audit(at, admin, action, target, detail) VALUES(?,?,?,?,?)`,
		float64(time.Now().Unix()), adminID, action, targetID, detail)
}

func (s *Server) recentAudit(limit int) []map[string]any {
	out := []map[string]any{}
	d := auxDB(s.baseRoot)
	if d == nil {
		return out
	}
	rows, err := d.Query(`SELECT at, admin, action, target, detail FROM audit ORDER BY id DESC LIMIT ?`, limit)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var at float64
		var admin, action, target, detail string
		if rows.Scan(&at, &admin, &action, &target, &detail) == nil {
			out = append(out, map[string]any{"at": at, "admin": admin, "action": action, "target": target, "detail": detail})
		}
	}
	return out
}

func readJSONLinesReverse(path string, limit int) []map[string]any {
	out := []map[string]any{}
	b, err := os.ReadFile(path)
	if err != nil {
		return out
	}
	lines := strings.Split(strings.TrimSpace(string(b)), "\n")
	for i := len(lines) - 1; i >= 0 && len(out) < limit; i-- {
		line := strings.TrimSpace(lines[i])
		if line == "" {
			continue
		}
		var m map[string]any
		if json.Unmarshal([]byte(line), &m) == nil && m != nil {
			out = append(out, m)
		}
	}
	return out
}

// adminGate：不是账号模式或不是管理员 → 403 并返回 false。
func (s *Server) adminGate(w http.ResponseWriter, r *http.Request) (string, bool) {
	if !s.AuthOn || s.auth == nil {
		writeJSON(w, 403, map[string]any{"error": "auth_off", "message": "账号模式关闭时没有后台管理"})
		return "", false
	}
	uid := s.uidOf(r)
	if uid == "" || !s.auth.isAdmin(uid) {
		writeJSON(w, 403, map[string]any{"error": "forbidden", "message": "需要管理员账号"})
		return "", false
	}
	return uid, true
}

func (a *authStore) snapshotUsers() []authUser {
	a.mu.Lock()
	defer a.mu.Unlock()
	out := make([]authUser, 0, len(a.users))
	for _, u := range a.users {
		if u != nil {
			out = append(out, *u)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt > out[j].CreatedAt })
	return out
}

func (a *authStore) countAdminsLocked() int {
	n := 0
	for _, u := range a.users {
		if u != nil && u.Admin && !u.Disabled {
			n++
		}
	}
	return n
}

func (s *Server) userTopicsCount(uid string) int {
	m, _ := filepath.Glob(filepath.Join(s.baseRoot, "u", uid, "topics", "*.json"))
	return len(m)
}

func (s *Server) adminOverview(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.adminGate(w, r); !ok {
		return
	}
	users := s.auth.snapshotUsers()
	counts := map[string]int{"total": len(users), "guests": 0, "registered": 0, "admins": 0, "disabled": 0}
	for _, u := range users {
		if u.Guest {
			counts["guests"]++
		} else {
			counts["registered"]++
		}
		if u.Admin {
			counts["admins"]++
		}
		if u.Disabled {
			counts["disabled"]++
		}
	}
	topicFiles, _ := filepath.Glob(filepath.Join(s.baseRoot, "u", "*", "topics", "*.json"))
	usage := getUsage(s.baseRoot).daily(7)
	todayTotal, todayActive := 0, 0
	if len(usage) > 0 {
		last := usage[len(usage)-1]
		if v, ok := last["total"].(int); ok {
			todayTotal = v
		}
		if v, ok := last["active"].(int); ok {
			todayActive = v
		}
	}
	reports := readJSONLinesReverse(filepath.Join(s.baseRoot, "reports.jsonl"), 100000)
	writeJSON(w, 200, map[string]any{
		"ok": true, "version": s.Version, "model": s.Model, "auth": true,
		"uptimeSec": int(time.Since(s.StartedAt).Seconds()),
		"users":     counts,
		"topics":    len(topicFiles),
		"reports":   len(reports),
		"today":     map[string]any{"generations": todayTotal, "activeUsers": todayActive},
		"usage7":    usage,
		"db":        s.DB.Summary(7),
	})
}

func (s *Server) adminUsers(w http.ResponseWriter, r *http.Request) {
	adminID, ok := s.adminGate(w, r)
	if !ok {
		return
	}
	switch r.Method {
	case http.MethodGet:
		q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
		usage := getUsage(s.baseRoot)
		snap := s.auth.snapshotUsers()
		out := make([]map[string]any, 0, len(snap))
		for _, u := range snap {
			if q != "" && !strings.Contains(strings.ToLower(u.ID), q) && !strings.Contains(strings.ToLower(u.Email), q) {
				continue
			}
			out = append(out, map[string]any{
				"id": u.ID, "email": u.Email, "guest": u.Guest, "admin": u.Admin,
				"disabled": u.Disabled, "createdAt": u.CreatedAt, "quotaOverride": u.QuotaLimit,
				"quotaLimit": s.quotaForUser(u),
				"topics":     s.userTopicsCount(u.ID), "usageToday": usage.used(u.ID),
			})
		}
		writeJSON(w, 200, map[string]any{"ok": true, "users": out, "total": len(out), "self": adminID})
		return
	case http.MethodPost:
	default:
		writeJSON(w, 405, map[string]any{"error": "GET or POST"})
		return
	}
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	tid := strings.TrimSpace(str(b["id"]))
	action := strings.TrimSpace(str(b["action"]))
	if tid == "" || action == "" {
		writeJSON(w, 400, map[string]any{"error": "need id and action"})
		return
	}
	if action != "disable" && action != "enable" && action != "promote" && action != "demote" && action != "delete" && action != "quota" {
		writeJSON(w, 400, map[string]any{"error": "unknown action"})
		return
	}
	if action == "quota" {
		lim := intOf(b["limit"])
		if lim < 0 || lim > 10000 {
			writeJSON(w, 400, map[string]any{"error": "bad_quota", "message": "个人额度需在 0–10000 之间（0 表示恢复默认）"})
			return
		}
		a := s.auth
		a.mu.Lock()
		u := a.users[tid]
		if u == nil {
			a.mu.Unlock()
			writeJSON(w, 404, map[string]any{"error": "no such user"})
			return
		}
		u.QuotaLimit = lim
		a.saveLocked()
		info := map[string]any{"id": u.ID, "email": u.Email, "quotaOverride": u.QuotaLimit, "quotaLimit": s.quotaForUser(*u)}
		a.mu.Unlock()
		detail := "恢复默认额度"
		if lim > 0 {
			detail = fmt.Sprintf("每日额度 %d 次", lim)
		}
		s.appendAudit(adminID, "user.quota", tid, strings.TrimSpace(str(info["email"])+" "+detail))
		writeJSON(w, 200, map[string]any{"ok": true, "action": action, "user": info})
		return
	}
	if tid == adminID && (action == "disable" || action == "demote" || action == "delete") {
		writeJSON(w, 400, map[string]any{"error": "self_forbidden", "message": "不能停用、降级或删除自己"})
		return
	}
	a := s.auth
	a.mu.Lock()
	u := a.users[tid]
	if u == nil {
		a.mu.Unlock()
		writeJSON(w, 404, map[string]any{"error": "no such user"})
		return
	}
	if (action == "demote" || action == "delete") && u.Admin && a.countAdminsLocked() <= 1 {
		a.mu.Unlock()
		writeJSON(w, 400, map[string]any{"error": "last_admin", "message": "至少要保留一名启用中的管理员"})
		return
	}
	switch action {
	case "disable":
		u.Disabled = true
		for sid, s2 := range a.sessions {
			if s2.UID == tid {
				delete(a.sessions, sid)
			}
		}
	case "enable":
		u.Disabled = false
	case "promote":
		u.Admin = true
		u.Disabled = false
	case "demote":
		u.Admin = false
	case "delete":
		delete(a.users, tid)
		email := normalizeEmail(u.Email)
		if email != "" && a.emails[email] == tid {
			delete(a.emails, email)
		}
		for sid, s2 := range a.sessions {
			if s2.UID == tid {
				delete(a.sessions, sid)
			}
		}
	}
	a.saveLocked()
	info := map[string]any{"id": u.ID, "email": u.Email, "guest": u.Guest, "admin": u.Admin, "disabled": u.Disabled}
	a.mu.Unlock()

	if action == "delete" {
		_ = os.RemoveAll(filepath.Join(s.baseRoot, "u", tid))
		getUsage(s.baseRoot).purge(tid)
		s.appendAudit(adminID, action, tid, "删除账号与数据"+str(info["email"]))
		writeJSON(w, 200, map[string]any{"ok": true, "id": tid, "action": action})
		return
	}
	s.appendAudit(adminID, action, tid, str(info["email"]))
	writeJSON(w, 200, map[string]any{"ok": true, "action": action, "user": info})
}

func (u *usageStore) purge(uid string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if d := auxDB(u.root); d != nil {
		_, _ = d.Exec(`DELETE FROM usage WHERE uid = ?`, uid)
	}
}

func (s *Server) adminReports(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.adminGate(w, r); !ok {
		return
	}
	limit := 100
	if v, ok := toF(r.URL.Query().Get("limit")); ok && v > 0 {
		limit = int(v)
	}
	if limit > 500 {
		limit = 500
	}
	items := readJSONLinesReverse(filepath.Join(s.baseRoot, "reports.jsonl"), limit)
	writeJSON(w, 200, map[string]any{"ok": true, "reports": items})
}

func (s *Server) adminAudit(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.adminGate(w, r); !ok {
		return
	}
	limit := 100
	if v, ok := toF(r.URL.Query().Get("limit")); ok && v > 0 {
		limit = int(v)
	}
	if limit > 500 {
		limit = 500
	}
	writeJSON(w, 200, map[string]any{"ok": true, "entries": s.recentAudit(limit)})
}

func (s *Server) adminUsage(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.adminGate(w, r); !ok {
		return
	}
	days := 14
	if v, ok := toF(r.URL.Query().Get("days")); ok && v > 0 {
		days = int(v)
	}
	if days > 90 {
		days = 90
	}
	writeJSON(w, 200, map[string]any{"ok": true, "days": getUsage(s.baseRoot).daily(days)})
}

// adminDB 返回事件库的信息与聚合（SQLite）。
func (s *Server) adminDB(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.adminGate(w, r); !ok {
		return
	}
	writeJSON(w, 200, s.DB.Summary(14))
}

package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type adminSourceRow struct {
	ID        string  `json:"id"`
	UID       string  `json:"uid"`
	Owner     string  `json:"owner"`
	Title     string  `json:"title"`
	Kind      string  `json:"kind"`
	Chars     int     `json:"chars"`
	Origin    string  `json:"origin,omitempty"`
	Extractor string  `json:"extractor,omitempty"`
	CreatedAt float64 `json:"createdAt"`
	Preview   string  `json:"preview,omitempty"`
}

type adminSourceFile struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	Kind      string  `json:"kind"`
	Chars     int     `json:"chars"`
	Origin    string  `json:"origin"`
	Extractor string  `json:"extractor"`
	Text      string  `json:"text"`
	CreatedAt float64 `json:"createdAt"`
}

type adminUserAgg struct {
	UID   string `json:"uid"`
	Owner string `json:"owner"`
	Count int    `json:"count"`
	Chars int    `json:"chars"`
}

type adminSourcesData struct {
	rows       []adminSourceRow
	byKind     map[string]int
	totalChars int
	userAgg    map[string]*adminUserAgg
}

// collectAdminSources：扫描本机 sources 与 data/u/<uid>/sources，汇总资料列表与用量。
func collectAdminSources(baseRoot string, owners map[string]string, q string) adminSourcesData {
	type scan struct {
		dir string
		uid string
	}
	scans := []scan{{dir: filepath.Join(baseRoot, "sources"), uid: ""}}
	if m, _ := filepath.Glob(filepath.Join(baseRoot, "u", "*", "sources")); len(m) > 0 {
		for _, dir := range m {
			uid := filepath.Base(filepath.Dir(dir))
			scans = append(scans, scan{dir: dir, uid: uid})
		}
	}
	out := adminSourcesData{byKind: map[string]int{}, userAgg: map[string]*adminUserAgg{}}
	for _, sc := range scans {
		glob, _ := filepath.Glob(filepath.Join(sc.dir, "*.json"))
		for _, fp := range glob {
			b, err := os.ReadFile(fp)
			if err != nil {
				continue
			}
			var f adminSourceFile
			if json.Unmarshal(b, &f) != nil || f.ID == "" {
				continue
			}
			owner := owners[sc.uid]
			if owner == "" {
				if sc.uid == "" {
					owner = "本机"
				} else {
					owner = "未知用户 " + sc.uid
				}
			}
			chars := f.Chars
			if chars == 0 {
				chars = len([]rune(f.Text))
			}
			kind := f.Kind
			if kind == "" {
				kind = "text"
			}
			if q != "" && !strings.Contains(strings.ToLower(f.Title), q) && !strings.Contains(strings.ToLower(owner), q) && !strings.Contains(strings.ToLower(kind), q) {
				continue
			}
			out.byKind[kind]++
			out.totalChars += chars
			ag := out.userAgg[sc.uid]
			if ag == nil {
				ag = &adminUserAgg{UID: sc.uid, Owner: owner}
				out.userAgg[sc.uid] = ag
			}
			ag.Count++
			ag.Chars += chars
			preview := f.Text
			if rn := []rune(preview); len(rn) > 60 {
				preview = string(rn[:60]) + "…"
			}
			out.rows = append(out.rows, adminSourceRow{
				ID: f.ID, UID: sc.uid, Owner: owner, Title: f.Title, Kind: kind, Chars: chars,
				Origin: f.Origin, Extractor: f.Extractor, CreatedAt: f.CreatedAt, Preview: preview,
			})
		}
	}
	return out
}

// adminSources：后台资料列表与用量汇总（跨用户）。
// GET /api/admin/sources?q=&limit=200
func (s *Server) adminSources(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.adminGate(w, r); !ok {
		return
	}
	if r.Method != http.MethodGet {
		writeJSON(w, 405, map[string]any{"error": "GET only"})
		return
	}
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	limit := 200
	if v, ok := toF(r.URL.Query().Get("limit")); ok && v > 0 {
		limit = int(v)
	}
	if limit > 1000 {
		limit = 1000
	}

	owners := map[string]string{"": "本机"}
	for _, u := range s.auth.snapshotUsers() {
		name := u.Email
		if name == "" {
			name = "游客 " + u.ID
		}
		owners[u.ID] = name
	}
	data := collectAdminSources(s.baseRoot, owners, q)
	sort.Slice(data.rows, func(i, j int) bool { return data.rows[i].CreatedAt > data.rows[j].CreatedAt })
	total := len(data.rows)
	top := make([]map[string]any, 0, len(data.userAgg))
	for _, ag := range data.userAgg {
		top = append(top, map[string]any{"uid": ag.UID, "owner": ag.Owner, "count": ag.Count, "chars": ag.Chars})
	}
	sort.Slice(top, func(i, j int) bool {
		ci, _ := top[i]["chars"].(int)
		cj, _ := top[j]["chars"].(int)
		return ci > cj
	})
	if len(top) > 5 {
		top = top[:5]
	}
	rows := data.rows
	if len(rows) > limit {
		rows = rows[:limit]
	}
	writeJSON(w, 200, map[string]any{
		"ok": true, "total": total, "shown": len(rows), "q": q,
		"summary":  map[string]any{"byKind": data.byKind, "chars": data.totalChars, "users": len(data.userAgg), "kinds": len(data.byKind)},
		"topUsers": top, "sources": rows,
	})
}

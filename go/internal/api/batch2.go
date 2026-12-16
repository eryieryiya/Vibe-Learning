package api

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"vibe-learning/internal/store"
)

// ---------- M1 笔记索引 ----------

func (s *Server) rebuildNotesIndex() {
	type group struct {
		tag  string
		recs []map[string]any
	}
	groups := map[string][]map[string]any{}
	items, _ := s.Store.ListTopics()
	for _, it := range items {
		rec, err := s.Store.ReadTopic(it.ID)
		if err != nil {
			continue
		}
		spec, _ := rec["spec"].(map[string]any)
		tag := "未分类"
		if ts_, ok := rec["tags"].([]any); ok && len(ts_) > 0 && str(ts_[0]) != "" {
			tag = str(ts_[0])
		} else if ts_, ok := spec["tags"].([]any); ok && len(ts_) > 0 && str(ts_[0]) != "" {
			tag = str(ts_[0])
		}
		groups[tag] = append(groups[tag], rec)
	}
	total := 0
	for _, v := range groups {
		total += len(v)
	}
	L := []string{"# Vibe-Learning 笔记索引", "", fmt.Sprintf("共 %d 篇。", total), ""}
	tags := make([]string, 0, len(groups))
	for t := range groups {
		tags = append(tags, t)
	}
	sort.Strings(tags)
	for _, tag := range tags {
		L = append(L, "## "+tag, "")
		recs := groups[tag]
		sort.SliceStable(recs, func(i, j int) bool { return numOf(recs[i]["createdAt"]) > numOf(recs[j]["createdAt"]) })
		for _, rec := range recs {
			spec, _ := rec["spec"].(map[string]any)
			title := str(spec["title"])
			if title == "" {
				title = str(rec["question"])
			}
			steps, _ := spec["steps"].([]any)
			L = append(L, fmt.Sprintf("- [%s](%s) · %d 页", title, noteSlug(rec), len(steps)))
		}
		L = append(L, "")
	}
	_ = os.MkdirAll(s.dir("notes"), 0o755)
	_ = os.WriteFile(filepath.Join(s.dir("notes"), "INDEX.md"),
		[]byte(strings.ReplaceAll(strings.Join(L, "\n"), "\n", "\r\n")), 0o644)
}

func (s *Server) notesIndex(w http.ResponseWriter, r *http.Request) {
	s.rebuildNotesIndex()
	b, err := os.ReadFile(filepath.Join(s.dir("notes"), "INDEX.md"))
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no notes yet"})
		return
	}
	w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
	_, _ = w.Write(b)
}

// ---------- M2 导出全部笔记 ----------

func (s *Server) notesExport(w http.ResponseWriter, r *http.Request) {
	_ = os.MkdirAll(s.dir("notes"), 0o755)
	n := 0
	items, _ := s.Store.ListTopics()
	for _, it := range items {
		rec, err := s.Store.ReadTopic(it.ID)
		if err != nil {
			continue
		}
		slug := noteSlug(rec)
		if slug == "" {
			continue
		}
		if err := os.WriteFile(filepath.Join(s.dir("notes"), slug),
			[]byte(strings.ReplaceAll(noteMarkdown(rec), "\n", "\r\n")), 0o644); err == nil {
			n++
		}
	}
	s.rebuildNotesIndex()
	writeJSON(w, 200, map[string]any{"ok": true, "exported": n, "dir": s.dir("notes")})
}

// ---------- M3 单篇导出 ----------

func (s *Server) noteGet(w http.ResponseWriter, r *http.Request) {
	tid := strings.TrimPrefix(r.URL.Path, "/api/note/")
	tid = strings.TrimSuffix(tid, ".md")
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such topic"})
		return
	}
	w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.md"`, str(rec["id"])))
	_, _ = w.Write([]byte(toMarkdown(rec)))
}

// ---------- G3 绑定话题到课程节点 ----------

func (s *Server) courseLink(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	c, err := s.Store.ReadCourse(str(b["courseId"]))
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such course"})
		return
	}
	nid, tid := str(b["nodeId"]), str(b["topicId"])
	if _, err := s.Store.ReadTopic(tid); err != nil {
		writeJSON(w, 400, map[string]any{"error": "bad node or topic"})
		return
	}
	found := false
	if nodes, ok := c["nodes"].([]any); ok {
		for _, rn := range nodes {
			if n, ok := rn.(map[string]any); ok && str(n["id"]) == nid {
				n["topicId"] = tid
				found = true
				break
			}
		}
	}
	if !found {
		writeJSON(w, 400, map[string]any{"error": "bad node or topic"})
		return
	}
	if err := store.SaveJSONAtomic(filepath.Join(s.dir("courses"), str(c["id"])+".json"), c); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// ---------- G4 从体系里摘出话题 ----------

func (s *Server) unlink(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	tid := str(b["topicId"])
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such topic"})
		return
	}
	if cr, ok := rec["course"].(map[string]any); ok {
		if cid := str(cr["id"]); cid != "" {
			if c, err := s.Store.ReadCourse(cid); err == nil {
				if nodes, ok := c["nodes"].([]any); ok {
					for _, rn := range nodes {
						if n, ok := rn.(map[string]any); ok && str(n["topicId"]) == tid {
							n["topicId"] = nil
						}
					}
				}
				_ = store.SaveJSONAtomic(filepath.Join(s.dir("courses"), cid+".json"), c)
			}
		}
	}
	delete(rec, "course")
	if err := s.Store.SaveTopic(tid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

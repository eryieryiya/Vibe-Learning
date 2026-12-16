package api

import (
	"archive/zip"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"vibe-learning/internal/generate"
	"vibe-learning/internal/store"
)

// ---------- M4 改标题与标签 ----------

func (s *Server) topicMeta(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	tid := str(b["id"])
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such topic"})
		return
	}
	spec, _ := rec["spec"].(map[string]any)
	if spec == nil {
		spec = map[string]any{}
		rec["spec"] = spec
	}
	changed := map[string]any{}
	if _, has := b["title"]; has {
		title := clipRunes(strings.TrimSpace(str(b["title"])), 40)
		if title == "" {
			writeJSON(w, 400, map[string]any{"error": "标题不能为空"})
			return
		}
		spec["title"] = title
		changed["title"] = title
	}
	if raw, has := b["tags"]; has {
		items := []any{}
		switch v := raw.(type) {
		case string:
			for _, p := range regexp.MustCompile(`[,，\s]+`).Split(v, -1) {
				if p != "" {
					items = append(items, p)
				}
			}
		case []any:
			items = v
		}
		tags := []any{}
		for _, x := range items {
			t := clipRunes(strings.TrimSpace(str(x)), 8)
			if t == "" {
				continue
			}
			dup := false
			for _, y := range tags {
				if str(y) == t {
					dup = true
				}
			}
			if !dup {
				tags = append(tags, t)
			}
		}
		if len(tags) > 6 {
			tags = tags[:6]
		}
		rec["tags"] = tags
		spec["tags"] = tags
		changed["tags"] = tags
	}
	if len(changed) == 0 {
		writeJSON(w, 400, map[string]any{"error": "nothing to change"})
		return
	}
	edits, _ := rec["edits"].([]any)
	edits = append(edits, map[string]any{"at": float64(time.Now().Unix()), "kind": "meta", "changed": changed})
	rec["edits"] = edits
	if err := s.Store.SaveTopic(tid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	tags, _ := rec["tags"].([]any)
	if tags == nil {
		tags = []any{}
	}
	writeJSON(w, 200, map[string]any{"ok": true, "title": spec["title"], "tags": tags})
}

// ---------- M5 学习计划 ----------

func (s *Server) plan(w http.ResponseWriter, r *http.Request) {
	st := s.Store.Settings()
	writeJSON(w, 200, map[string]any{"plan": st["plan"]})
}

// ---------- Q5 质检状态 ----------

func (s *Server) qualityGet(w http.ResponseWriter, r *http.Request) {
	tid := strings.TrimPrefix(r.URL.Path, "/api/quality/")
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such topic"})
		return
	}
	q, ok := rec["quality"].(map[string]any)
	if !ok || q == nil {
		q = map[string]any{"status": "off"}
	}
	writeJSON(w, 200, map[string]any{"id": rec["id"], "quality": q})
}

// ---------- Q8 写标签 ----------

func (s *Server) tags(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	tid := str(b["id"])
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such topic"})
		return
	}
	tags := []any{}
	if arr, ok := b["tags"].([]any); ok {
		for _, x := range arr {
			t := clipRunes(strings.TrimSpace(str(x)), 12)
			if t == "" {
				continue
			}
			tags = append(tags, t)
			if len(tags) >= 8 {
				break
			}
		}
	}
	rec["tags"] = tags
	if err := s.Store.SaveTopic(tid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "tags": tags})
}

// ---------- Q1 澄清问题 ----------

func (s *Server) clarify(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	q := clipRunes(strings.TrimSpace(str(b["question"])), 300)
	if q == "" {
		writeJSON(w, 400, map[string]any{"error": "question required"})
		return
	}
	raw, err := s.clientWith("", 25).Complete(generate.ClarifySystem(), q)
	if err != nil {
		writeJSON(w, 200, map[string]any{"ok": true, "questions": []any{}, "degraded": true})
		return
	}
	data, err := parseJSONObject(raw)
	if err != nil {
		writeJSON(w, 200, map[string]any{"ok": true, "questions": []any{}, "degraded": true})
		return
	}
	out := []any{}
	if qs, ok := data["questions"].([]any); ok {
		for _, it := range qs {
			if len(out) >= 2 {
				break
			}
			m, ok := it.(map[string]any)
			if !ok {
				continue
			}
			text := clipRunes(strings.TrimSpace(str(m["q"])), 80)
			opts := []any{}
			if os_, ok := m["options"].([]any); ok {
				for _, o := range os_ {
					o2 := clipRunes(strings.TrimSpace(str(o)), 20)
					if o2 != "" && len(opts) < 3 {
						opts = append(opts, o2)
					}
				}
			}
			if text != "" {
				out = append(out, map[string]any{"q": text, "options": opts})
			}
		}
	}
	writeJSON(w, 200, map[string]any{"ok": true, "questions": out})
}

// ---------- R3 备份恢复 ----------

func (s *Server) backupRestore(w http.ResponseWriter, name string) {
	if !backupRe.MatchString(name) {
		writeJSON(w, 400, map[string]any{"error": "非法备份名"})
		return
	}
	fp := filepath.Join(s.dir("backups"), name)
	if _, err := os.Stat(fp); err != nil {
		writeJSON(w, 404, map[string]any{"error": "备份不存在"})
		return
	}
	zr, err := zip.OpenReader(fp)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": "恢复失败"})
		return
	}
	defer zr.Close()
	restored := map[string]int{"topics": 0, "courses": 0, "notes": 0, "settings": 0}
	for _, zf := range zr.File {
		norm := strings.ReplaceAll(filepath.Clean(zf.Name), "\\", "/")
		if strings.HasPrefix(norm, "..") || strings.HasPrefix(norm, "/") {
			continue
		}
		head := strings.SplitN(norm, "/", 2)[0]
		if head != "topics" && head != "courses" && head != "notes" && norm != "settings.json" {
			continue
		}
		rc, err := zf.Open()
		if err != nil {
			continue
		}
		data := make([]byte, 0, zf.UncompressedSize64)
		buf := make([]byte, 32*1024)
		for {
			n, err := rc.Read(buf)
			if n > 0 {
				data = append(data, buf[:n]...)
			}
			if err != nil {
				break
			}
		}
		rc.Close()
		if norm == "settings.json" {
			_ = os.WriteFile(s.Store.SettingsPath(), data, 0o644)
			restored["settings"] = 1
			continue
		}
		base := filepath.Base(norm)
		if base == "" || base == "." || strings.HasPrefix(base, ".") {
			continue
		}
		dstDir := filepath.Join(s.Store.Root, head)
		_ = os.MkdirAll(dstDir, 0o755)
		dst := filepath.Join(dstDir, base)
		if err := os.WriteFile(dst, data, 0o644); err != nil {
			continue
		}
		restored[head]++
	}
	writeJSON(w, 200, map[string]any{"ok": true, "name": name, "restored": restored})
}

var _ = store.SaveJSONAtomic

package api

import (
	"archive/zip"
	cryptorand "crypto/rand"
	"encoding/hex"
	"net/url"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"vibepi/internal/store"
)

func (s *Server) dir(name string) string { return filepath.Join(s.Store.Root, name) }

// ---------- 疑点 ----------

func (s *Server) collectDoubts(status string) []map[string]any {
	out := []map[string]any{}
	files, _ := filepath.Glob(filepath.Join(s.dir("topics"), "*.json"))
	for _, f := range files {
		rec, err := store.LoadJSON(f)
		if err != nil {
			continue
		}
		ds, _ := rec["doubts"].([]any)
		for _, rd := range ds {
			d, ok := rd.(map[string]any)
			if !ok {
				continue
			}
			if status != "" && str(d["status"]) != status {
				continue
			}
			item := map[string]any{}
			for k, v := range d {
				item[k] = v
			}
			item["topicId"] = rec["id"]
			sp, _ := rec["spec"].(map[string]any)
			t := str(sp["title"])
			if t == "" {
				t = str(rec["question"])
			}
			item["topic"] = t
			out = append(out, item)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return numOf(out[i]["at"]) > numOf(out[j]["at"]) })
	if len(out) > 200 {
		out = out[:200]
	}
	return out
}

func (s *Server) doubts(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	items := s.collectDoubts(status)
	openN := len(s.collectDoubts("open"))
	writeJSON(w, 200, map[string]any{"doubts": items, "open": openN})
}

func (s *Server) doubtCreate(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	tid := str(b["topicId"])
	text := strings.TrimSpace(str(b["text"]))
	if text == "" {
		writeJSON(w, 400, map[string]any{"error": "need text"})
		return
	}
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		writeJSON(w, 200, map[string]any{"ok": false, "message": "没有这篇话题"})
		return
	}
	ds, _ := rec["doubts"].([]any)
	txt := clipRunes(text, 200)
	for _, rd := range ds {
		if d, ok := rd.(map[string]any); ok && str(d["text"]) == txt {
			st := str(d["status"])
			if st == "open" || st == "investigating" {
				writeJSON(w, 200, map[string]any{"ok": true, "duplicated": true})
				return
			}
		}
	}
	src := str(b["source"])
	switch src {
	case "model", "critic", "quiz", "user", "organize":
	default:
		src = "user"
	}
	by := "auto"
	if src == "user" {
		by = "user"
	}
	d := map[string]any{"id": "d" + randHex(8), "text": txt, "source": src, "page": b["page"],
		"term": str(b["term"]), "status": "open", "at": float64(time.Now().Unix()), "resolution": "", "by": by}
	ds = append(ds, d)
	rec["doubts"] = ds
	if err := s.Store.SaveTopic(tid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "doubt": d})
}

func (s *Server) doubtUpdate(w http.ResponseWriter, r *http.Request) {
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
	did := str(b["doubtId"])
	status := str(b["status"])
	switch status {
	case "open", "investigating", "resolved", "accepted", "dropped":
	default:
		writeJSON(w, 400, map[string]any{"error": "bad status"})
		return
	}
	res := strings.TrimSpace(str(b["resolution"]))
	if status == "resolved" && res == "" {
		writeJSON(w, 400, map[string]any{"error": "解决必须写结论"})
		return
	}
	ds, _ := rec["doubts"].([]any)
	for _, rd := range ds {
		d, ok := rd.(map[string]any)
		if !ok || str(d["id"]) != did {
			continue
		}
		d["status"] = status
		d["by"] = "user"
		d["updatedAt"] = float64(time.Now().Unix())
		if res != "" {
			d["resolution"] = clipRunes(res, 400)
		}
		rec["doubts"] = ds
		if err := s.Store.SaveTopic(tid, rec); err != nil {
			writeJSON(w, 500, map[string]any{"error": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true, "doubt": d})
		return
	}
	writeJSON(w, 404, map[string]any{"error": "no such doubt"})
}

// ---------- 删除 / 回收站 ----------

func (s *Server) deleteTopic(w http.ResponseWriter, r *http.Request) {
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
	sp, _ := rec["spec"].(map[string]any)
	title := str(sp["title"])
	if title == "" {
		title = str(rec["question"])
	}
	if title == "" {
		title = tid
	}
	rec["deletedAt"] = float64(time.Now().Unix())
	trashDir := s.dir("trash")
	_ = os.MkdirAll(trashDir, 0o755)
	dst := filepath.Join(trashDir, tid+".json")
	if err := store.SaveJSONAtomic(dst, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": "删除失败"})
		return
	}
	_ = os.Remove(filepath.Join(s.dir("topics"), tid+".json"))
	// 概念卡一并删掉
	for _, c := range s.conceptsOfTopic(tid) {
		_ = os.Remove(filepath.Join(s.dir("concepts"), str(c["id"])+".json"))
	}
	// 课程回链置空
	files, _ := filepath.Glob(filepath.Join(s.dir("courses"), "*.json"))
	for _, f := range files {
		c, err := store.LoadJSON(f)
		if err != nil {
			continue
		}
		touched := false
		if nodes, ok := c["nodes"].([]any); ok {
			for _, rn := range nodes {
				if n, ok := rn.(map[string]any); ok && str(n["topicId"]) == tid {
					n["topicId"] = nil
					touched = true
				}
			}
		}
		if touched {
			_ = store.SaveJSONAtomic(f, c)
		}
	}
	// 笔记移入回收站
	slug := noteSlug(rec)
	if slug != "" {
		nfp := filepath.Join(s.dir("notes"), slug)
		if _, err := os.Stat(nfp); err == nil {
			_ = os.Rename(nfp, filepath.Join(trashDir, tid+".md"))
		}
	}
	writeJSON(w, 200, map[string]any{"ok": true, "id": tid, "title": title, "trash": dst})
}

func (s *Server) conceptsOfTopic(tid string) []map[string]any {
	out := []map[string]any{}
	files, _ := filepath.Glob(filepath.Join(s.dir("concepts"), "*.json"))
	for _, f := range files {
		c, err := store.LoadJSON(f)
		if err != nil {
			continue
		}
		if str(c["topicId"]) == tid {
			out = append(out, c)
		}
	}
	return out
}

func (s *Server) restore(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	tid := str(b["id"])
	src := filepath.Join(s.dir("trash"), tid+".json")
	rec, err := store.LoadJSON(src)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "回收站里没有这条"})
		return
	}
	delete(rec, "deletedAt")
	if err := s.Store.SaveTopic(tid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": "恢复失败"})
		return
	}
	_ = os.Remove(src)
	md := filepath.Join(s.dir("trash"), tid+".md")
	if _, err := os.Stat(md); err == nil {
		_ = os.Rename(md, filepath.Join(s.dir("notes"), noteSlug(rec)))
	}
	writeJSON(w, 200, map[string]any{"ok": true, "id": tid})
}

func (s *Server) purge(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	tid := str(b["id"])
	removed := 0
	for _, ext := range []string{".json", ".md"} {
		fp := filepath.Join(s.dir("trash"), tid+ext)
		if err := os.Remove(fp); err == nil {
			removed++
		}
	}
	if removed == 0 {
		writeJSON(w, 404, map[string]any{"error": "回收站里没有这条"})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "id": tid})
}

func (s *Server) trashList(w http.ResponseWriter, r *http.Request) {
	out := []map[string]any{}
	files, _ := filepath.Glob(filepath.Join(s.dir("trash"), "*.json"))
	sort.Sort(sort.Reverse(sort.StringSlice(files)))
	for _, f := range files {
		rec, _ := store.LoadJSON(f)
		sp, _ := rec["spec"].(map[string]any)
		title := str(sp["title"])
		if title == "" {
			title = str(rec["question"])
		}
		if title == "" {
			title = strings.TrimSuffix(filepath.Base(f), ".json")
		}
		out = append(out, map[string]any{"id": strings.TrimSuffix(filepath.Base(f), ".json"),
			"title": title, "deletedAt": int(numOf(rec["deletedAt"]))})
	}
	writeJSON(w, 200, map[string]any{"items": out})
}

func noteSlug(rec map[string]any) string {
	sp, _ := rec["spec"].(map[string]any)
	title := strings.TrimSpace(str(sp["title"]))
	if title == "" {
		title = strings.TrimSpace(str(rec["question"]))
	}
	if title == "" {
		title = "未命名"
	}
	re := regexp.MustCompile(`[\\/:*?"<>|\s]+`)
	safe := strings.Trim(re.ReplaceAllString(title, "-"), "-")
	r := []rune(safe)
	if len(r) > 40 {
		r = r[:40]
		safe = strings.Trim(string(r), "-")
	}
	if safe == "" {
		safe = "note"
	}
	id := str(rec["id"])
	tail := id
	if len(id) > 4 {
		tail = id[len(id)-4:]
	}
	return safe + "-" + tail + ".md"
}

// ---------- 手改与回滚 ----------

func (s *Server) edit(w http.ResponseWriter, r *http.Request) {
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
	steps, _ := spec["steps"].([]any)
	idx := intOf(b["index"])
	if b["index"] == nil {
		writeJSON(w, 400, map[string]any{"error": "bad index"})
		return
	}
	if idx < 0 || idx >= len(steps) {
		writeJSON(w, 400, map[string]any{"error": "index out of range"})
		return
	}
	detail := str(b["detail"])
	if len([]rune(detail)) > 6000 {
		detail = string([]rune(detail)[:6000])
	}
	st, _ := steps[idx].(map[string]any)
	before := str(st["detail"])
	if detail == before {
		writeJSON(w, 200, map[string]any{"ok": true, "changed": false})
		return
	}
	st["detail"] = detail
	st["editedBy"] = "user"
	now := float64(time.Now().Unix())
	rec["updatedAt"] = now
	edits, _ := rec["edits"].([]any)
	edits = append(edits, map[string]any{"at": now, "source": "user", "stepIndex": idx,
		"before": clipRunes(before, 1200), "after": clipRunes(detail, 1200), "reason": "用户手改"})
	if len(edits) > 200 {
		edits = edits[len(edits)-200:]
	}
	rec["edits"] = edits
	if err := s.Store.SaveTopic(tid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "changed": true, "editedAt": now})
}

func (s *Server) rollback(w http.ResponseWriter, r *http.Request) {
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
	steps, _ := spec["steps"].([]any)
	idx := intOf(b["index"])
	if idx < 0 || idx >= len(steps) {
		writeJSON(w, 400, map[string]any{"error": "index out of range"})
		return
	}
	edits, _ := rec["edits"].([]any)
	var target map[string]any
	for i := len(edits) - 1; i >= 0; i-- {
		e, ok := edits[i].(map[string]any)
		if ok && intOf(e["stepIndex"]) == idx && str(e["source"]) != "rollback" {
			target = e
			break
		}
	}
	if target == nil {
		writeJSON(w, 400, map[string]any{"error": "no edit to roll back"})
		return
	}
	st, _ := steps[idx].(map[string]any)
	before, after := str(target["before"]), str(st["detail"])
	st["detail"] = before
	now := float64(time.Now().Unix())
	rec["updatedAt"] = now
	edits = append(edits, map[string]any{"at": now, "source": "rollback", "stepIndex": idx,
		"before": clipRunes(after, 1200), "after": clipRunes(before, 1200), "reason": "回滚到上一版"})
	rec["edits"] = edits
	if err := s.Store.SaveTopic(tid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "restored": clipRunes(before, 200)})
}

func (s *Server) editsGet(w http.ResponseWriter, r *http.Request) {
	tid := strings.TrimPrefix(r.URL.Path, "/api/edits/")
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such topic"})
		return
	}
	edits, _ := rec["edits"].([]any)
	if edits == nil {
		edits = []any{}
	}
	writeJSON(w, 200, map[string]any{"edits": edits})
}

// ---------- 手动排期 ----------

func (s *Server) schedule(w http.ResponseWriter, r *http.Request) {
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
	now := float64(time.Now().Unix())
	var nxt float64
	switch {
	case b["days"] != nil:
		d, ok := toF(b["days"])
		if !ok {
			writeJSON(w, 400, map[string]any{"error": "days must be number"})
			return
		}
		if d < 0 || d > 3650 {
			writeJSON(w, 400, map[string]any{"error": "days out of range"})
			return
		}
		nxt = now + d*86400
	case str(b["at"]) != "":
		t, err := parseAt(b["at"])
		if err != nil {
			writeJSON(w, 400, map[string]any{"error": "bad at"})
			return
		}
		nxt = t
	default:
		writeJSON(w, 400, map[string]any{"error": "need days or at"})
		return
	}
	rec["nextReviewAt"] = nxt
	iv := int((nxt-now)/86400 + 0.5)
	if iv < 1 {
		iv = 1
	}
	rec["intervalDays"] = iv
	rec["manualSchedule"] = true
	lg, _ := rec["scheduleLog"].([]any)
	lg = append(lg, map[string]any{"at": now, "next": nxt, "by": "user"})
	rec["scheduleLog"] = lg
	if err := s.Store.SaveTopic(tid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "nextReviewAt": nxt, "intervalDays": iv})
}

func parseAt(v any) (float64, error) {
	switch t := v.(type) {
	case float64:
		if t > 1e11 {
			return t / 1000, nil
		}
		return t, nil
	case string:
		if f, err := time.Parse(time.RFC3339, t); err == nil {
			return float64(f.Unix()), nil
		}
		if f, err := time.Parse("2006-01-02T15:04", t); err == nil {
			return float64(f.Unix()), nil
		}
		if f, err := time.Parse("2006-01-02", t); err == nil {
			return float64(f.Unix()), nil
		}
	}
	return 0, fmt.Errorf("bad at")
}

// ---------- 我的笔记 ----------

func (s *Server) mynote(w http.ResponseWriter, r *http.Request) {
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
	txt := str(b["text"])
	if len([]rune(txt)) > 8000 {
		txt = string([]rune(txt)[:8000])
	}
	rec["myNote"] = txt
	if err := s.Store.SaveTopic(tid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "length": len([]rune(txt))})
}

// ---------- 搜索 / 术语 ----------

func (s *Server) search(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	results := []map[string]any{}
	if q != "" {
		files, _ := filepath.Glob(filepath.Join(s.dir("topics"), "*.json"))
		for _, f := range files {
			rec, err := store.LoadJSON(f)
			if err != nil {
				continue
			}
			sp, _ := rec["spec"].(map[string]any)
			text := docText(rec)
			title := str(sp["title"])
			if title == "" {
				title = str(rec["question"])
			}
			if text == "" {
				continue
			}
			score := 0
			cnt := strings.Count(text, q)
			if cnt == 0 && !strings.Contains(title, q) {
				skip := true
				for bg := range bigrams(q) {
					if strings.Contains(text, bg) {
						skip = false
					}
				}
				if skip {
					continue
				}
			}
			score += cnt * 3
			if strings.Contains(title, q) {
				score += 15
			}
			for bg := range bigrams(q) {
				score += strings.Count(text, bg)
			}
			page := 0
			if steps, ok := sp["steps"].([]any); ok {
				for i, rs := range steps {
					if st, ok := rs.(map[string]any); ok {
						blob := str(st["detail"]) + str(st["caption"])
						if strings.Contains(blob, q) {
							page = i + 1
							break
						}
					}
				}
			}
			results = append(results, map[string]any{"id": rec["id"], "title": title,
				"tags": tagsOf(rec), "snippet": snippet(text, q), "page": page, "score": score,
				"at": numOf(rec["createdAt"])})
		}
		sort.SliceStable(results, func(i, j int) bool {
			if numOf(results[i]["score"]) != numOf(results[j]["score"]) {
				return numOf(results[i]["score"]) > numOf(results[j]["score"])
			}
			return numOf(results[i]["at"]) > numOf(results[j]["at"])
		})
		for _, x := range results {
			delete(x, "at")
		}
		if len(results) > 20 {
			results = results[:20]
		}
	}
	writeJSON(w, 200, map[string]any{"q": q, "results": results})
}

func tagsOf(rec map[string]any) []any {
	if t, ok := rec["tags"].([]any); ok {
		return t
	}
	return []any{}
}

func docText(rec map[string]any) string {
	sp, _ := rec["spec"].(map[string]any)
	parts := []string{str(rec["question"]), str(sp["title"]), str(sp["summary"])}
	if steps, ok := sp["steps"].([]any); ok {
		for _, rs := range steps {
			if st, ok := rs.(map[string]any); ok {
				parts = append(parts, str(st["caption"]), str(st["detail"]))
			}
		}
	}
	if ns, ok := sp["nodes"].([]any); ok {
		for _, rn := range ns {
			if n, ok := rn.(map[string]any); ok {
				parts = append(parts, str(n["label"]), str(n["plain"]))
			}
		}
	}
	if qs, ok := sp["quiz"].([]any); ok {
		for _, rq := range qs {
			if q, ok := rq.(map[string]any); ok {
				parts = append(parts, str(q["q"]), str(q["a"]))
			}
		}
	}
	tags := tagsOf(rec)
	if len(tags) == 0 {
		if ts, ok := sp["tags"].([]any); ok {
			tags = ts
		}
	}
	for _, tg := range tags {
		parts = append(parts, str(tg))
	}
	kept := make([]string, 0, len(parts))
	for _, p := range parts {
		if p != "" {
			kept = append(kept, p)
		}
	}
	return strings.Join(kept, "\n")
}

// bigrams 与 Python 的 _bigrams 同义：中文按二连字，英文按词。
func bigrams(text string) map[string]bool {
	out := map[string]bool{}
	rs := []rune(text)
	flushRun := func(run []rune) {
		if len(run) == 0 {
			return
		}
		if len(run) == 1 {
			out[string(run)] = true
			return
		}
		for i := 0; i+1 < len(run); i++ {
			out[string(run[i:i+2])] = true
		}
	}
	var cur []rune
	for _, r := range rs {
		if r >= 0x4e00 && r <= 0x9fff {
			cur = append(cur, r)
		} else {
			flushRun(cur)
			cur = cur[:0]
		}
	}
	flushRun(cur)
	// 英文/数字词
	reWord := regexp.MustCompile(`[A-Za-z0-9_+#.-]{2,}`)
	for _, w := range reWord.FindAllString(text, -1) {
		out[strings.ToLower(w)] = true
	}
	return out
}

func snippet(text, q string) string {
	const width = 44
	idx := strings.Index(text, q)
	if idx < 0 {
		for bg := range bigrams(q) {
			if i := strings.Index(text, bg); i >= 0 {
				idx = i
				break
			}
		}
	}
	if idx < 0 {
		r := []rune(text)
		if len(r) > width*2 {
			r = r[:width*2]
		}
		return strings.ReplaceAll(string(r), "\n", " ")
	}
	r := []rune(text)
	pos := len([]rune(text[:idx]))
	ql := len([]rune(q))
	a := pos - width
	if a < 0 {
		a = 0
	}
	b := pos + ql + width
	if b > len(r) {
		b = len(r)
	}
	out := strings.ReplaceAll(string(r[a:b]), "\n", " ")
	if a > 0 {
		out = "…" + out
	}
	if b < len(r) {
		out += "…"
	}
	return out
}

func (s *Server) termLookup(w http.ResponseWriter, r *http.Request) {
	label := decodePath(strings.TrimPrefix(r.URL.Path, "/api/term/"))
	key := strings.ToLower(strings.TrimSpace(label))
	out := []map[string]any{}
	files, _ := filepath.Glob(filepath.Join(s.dir("topics"), "*.json"))
	for _, f := range files {
		rec, err := store.LoadJSON(f)
		if err != nil {
			continue
		}
		sp, _ := rec["spec"].(map[string]any)
		var node map[string]any
		if ns, ok := sp["nodes"].([]any); ok {
			for _, rn := range ns {
				if n, ok := rn.(map[string]any); ok && strings.ToLower(str(n["label"])) == key {
					node = n
					break
				}
			}
		}
		if node == nil {
			continue
		}
		page := 0
		if node != nil {
			if steps, ok := sp["steps"].([]any); ok {
				for i, rs := range steps {
					if st, ok := rs.(map[string]any); ok {
						if fs, ok := st["focus"].([]any); ok {
							for _, f2 := range fs {
								if str(f2) == str(node["id"]) {
									page = i + 1
									break
								}
							}
						}
					}
					if page > 0 {
						break
					}
				}
			}
		}
		title := str(sp["title"])
		if title == "" {
			title = str(rec["question"])
		}
		plain := ""
		if node != nil {
			plain = str(node["plain"])
		}
		out = append(out, map[string]any{"id": rec["id"], "title": title, "plain": plain, "page": page})
		if len(out) >= 30 {
			break
		}
	}
	writeJSON(w, 200, map[string]any{"term": label, "topics": out})
}

// ---------- 笔记与备份 ----------

func (s *Server) notesList(w http.ResponseWriter, r *http.Request) {
	files, _ := filepath.Glob(filepath.Join(s.dir("notes"), "*.md"))
	names := []string{}
	for _, f := range files {
		names = append(names, filepath.Base(f))
	}
	sort.Strings(names)
	if len(names) > 200 {
		names = names[:200]
	}
	writeJSON(w, 200, map[string]any{"dir": s.dir("notes"), "files": names})
}

var backupRe = regexp.MustCompile(`^vibe-\d{8}-\d{6}\.zip$`)

func (s *Server) backupList(w http.ResponseWriter, r *http.Request) {
	out := []map[string]any{}
	files, _ := filepath.Glob(filepath.Join(s.dir("backups"), "vibe-*.zip"))
	sort.Sort(sort.Reverse(sort.StringSlice(files)))
	for _, f := range files {
		name := filepath.Base(f)
		if !backupRe.MatchString(name) {
			continue
		}
		fi, err := os.Stat(f)
		if err != nil {
			continue
		}
		counts := map[string]int{}
		if zr, err := zip.OpenReader(f); err == nil {
			for _, zf := range zr.File {
				key := strings.SplitN(zf.Name, "/", 2)[0]
				counts[key]++
			}
			zr.Close()
		}
		out = append(out, map[string]any{"name": name, "size": fi.Size(),
			"at": float64(fi.ModTime().Unix()), "files": counts})
	}
	writeJSON(w, 200, map[string]any{"backups": out})
}

func (s *Server) backup(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		s.backupList(w, r)
		return
	}
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	if str(b["action"]) == "restore" {
		writeJSON(w, 200, map[string]any{"ok": false, "message": "Go 版暂未实现备份恢复，请用 Python 版或手动解压"})
		return
	}
	bd := s.dir("backups")
	if err := os.MkdirAll(bd, 0o755); err != nil {
		writeJSON(w, 500, map[string]any{"ok": false, "message": err.Error()})
		return
	}
	name := "vibe-" + time.Now().Format("20060102-150405") + ".zip"
	fp := filepath.Join(bd, name)
	f, err := os.Create(fp)
	if err != nil {
		writeJSON(w, 500, map[string]any{"ok": false, "message": err.Error()})
		return
	}
	zw := zip.NewWriter(f)
	for _, sub := range []string{"topics", "concepts", "courses", "notes", "settings.json", "config.json"} {
		src := filepath.Join(s.Store.Root, sub)
		if fi, err := os.Stat(src); err == nil && !fi.IsDir() {
			if w2, err := zw.Create(sub); err == nil {
				if b, err := os.ReadFile(src); err == nil {
					_, _ = w2.Write(b)
				}
			}
			continue
		}
		_ = filepath.Walk(src, func(p string, info os.FileInfo, err error) error {
			if err != nil || info.IsDir() {
				return nil
			}
			rel, _ := filepath.Rel(s.Store.Root, p)
			w2, err := zw.Create(filepath.ToSlash(rel))
			if err != nil {
				return nil
			}
			if fh, err := os.Open(p); err == nil {
				_, _ = io.Copy(w2, fh)
				fh.Close()
			}
			return nil
		})
	}
	_ = zw.Close()
	_ = f.Close()
	fi, _ := os.Stat(fp)
	writeJSON(w, 200, map[string]any{"ok": true, "name": name, "size": fi.Size()})
}

func decodePath(s string) string {
	u, err := url.PathUnescape(s)
	if err != nil {
		return s
	}
	return u
}

func randHex(n int) string {
	b := make([]byte, (n+1)/2)
	_, _ = cryptorand.Read(b)
	return hex.EncodeToString(b)[:n]
}

func toF(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case int:
		return float64(n), true
	case string:
		var f float64
		if _, err := fmt.Sscanf(strings.TrimSpace(n), "%g", &f); err == nil {
			return f, true
		}
	}
	return 0, false
}

var _ = json.Marshal

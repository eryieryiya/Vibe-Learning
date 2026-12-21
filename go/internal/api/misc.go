package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"vibe-learning/internal/generate"
	"vibe-learning/internal/llm"
	"vibe-learning/internal/store"
)

func (s *Server) client() *llm.Client {
	key, _ := llm.APIKey(s.Store.Root)
	model := s.Model
	if model == "" {
		model = "opencode-go/deepseek-v4.1-flash"
	}
	return llm.NewClient(s.LLMBase, key, model, 240*time.Second)
}

// clientWith 指定模型与超时（自动评分按 grading.model / grading.timeout 走）。
func (s *Server) clientWith(model string, timeoutSec int) *llm.Client {
	key, _ := llm.APIKey(s.Store.Root)
	if model == "" {
		model = s.Model
	}
	if model == "" {
		model = "opencode-go/deepseek-v4.1-flash"
	}
	if timeoutSec <= 0 {
		timeoutSec = 240
	}
	return llm.NewClient(s.LLMBase, key, model, time.Duration(timeoutSec)*time.Second)
}

func (s *Server) readBody(w http.ResponseWriter, r *http.Request) (map[string]any, bool) {
	var b map[string]any
	if err := json.NewDecoder(r.Body).Decode(&b); err != nil {
		writeJSON(w, 400, map[string]any{"error": "bad json"})
		return nil, false
	}
	return b, true
}

// ---------- 概念连线 ----------

func (s *Server) conceptLink(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	a, z := str(b["from"]), str(b["to"])
	if a == "" || z == "" || a == z {
		writeJSON(w, 400, map[string]any{"error": "from/to required"})
		return
	}
	ca, _, err1 := s.Store.ReadConcept(a)
	_, _, err2 := s.Store.ReadConcept(z)
	if err1 != nil || err2 != nil {
		writeJSON(w, 404, map[string]any{"error": "no such concept"})
		return
	}
	kind := str(b["type"])
	if kind != "prereq" && kind != "part_of" && kind != "related" {
		kind = "related"
	}
	conf := floatOf(b["confidence"])
	if conf == 0 {
		conf = 1.0
	}
	origin := str(b["origin"])
	if origin == "" {
		origin = "manual"
	}
	links, _ := ca["links"].([]any)
	kept := make([]any, 0, len(links))
	for _, l := range links {
		if m, ok := l.(map[string]any); ok && str(m["to"]) == z {
			continue
		}
		kept = append(kept, l)
	}
	kept = append(kept, map[string]any{"to": z, "type": kind, "confidence": conf, "origin": origin})
	ca["links"] = kept
	if err := s.Store.SaveConcept(a, ca); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "concept": ca})
}

func (s *Server) conceptUnlink(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	a, z := str(b["from"]), str(b["to"])
	ca, _, err := s.Store.ReadConcept(a)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such concept"})
		return
	}
	links, _ := ca["links"].([]any)
	before := len(links)
	kept := make([]any, 0, len(links))
	for _, l := range links {
		if m, ok := l.(map[string]any); ok && str(m["to"]) == z {
			continue
		}
		kept = append(kept, l)
	}
	ca["links"] = kept
	_ = s.Store.SaveConcept(a, ca)
	writeJSON(w, 200, map[string]any{"ok": true, "removed": before - len(kept)})
}

func (s *Server) conceptDelete(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	cid := str(b["id"])
	if _, _, err := s.Store.ReadConcept(cid); err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such concept"})
		return
	}
	p := filepath.Join(s.Store.ConceptsDir(), cid+".json")
	if err := os.Remove(p); err != nil {
		writeJSON(w, 500, map[string]any{"error": "删除失败"})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// conceptSuggest：按同体系 / 共同词 / 同名给候选，不给 id 时给全库配对。
func (s *Server) conceptSuggest(w http.ResponseWriter, r *http.Request) {
	cid := r.URL.Query().Get("id")
	if cid != "" {
		writeJSON(w, 200, map[string]any{"suggestions": s.suggestFor(cid)})
		return
	}
	all, _ := s.Store.ListConcepts()
	pairs := []map[string]any{}
	seen := map[string]bool{}
	for i, c := range all {
		if i > 60 {
			break
		}
		for _, sug := range s.suggestFor(c.ID) {
			key := c.ID + "|" + str(sug["id"])
			if c.ID > str(sug["id"]) {
				key = str(sug["id"]) + "|" + c.ID
			}
			if seen[key] {
				continue
			}
			seen[key] = true
			pairs = append(pairs, map[string]any{
				"from": map[string]any{"id": c.ID, "name": c.Name},
				"to":   map[string]any{"id": sug["id"], "name": sug["name"]},
				"why":  sug["why"], "score": sug["score"],
			})
		}
	}
	sort.SliceStable(pairs, func(i, j int) bool { return numOf(pairs[i]["score"]) > numOf(pairs[j]["score"]) })
	if len(pairs) > 8 {
		pairs = pairs[:8]
	}
	writeJSON(w, 200, map[string]any{"pairs": pairs})
}

func (s *Server) suggestFor(cid string) []map[string]any {
	all, _ := s.Store.ListConcepts()
	var me *store.ConceptItem
	for i := range all {
		if all[i].ID == cid {
			me = &all[i]
			break
		}
	}
	if me == nil {
		return []map[string]any{}
	}
	linked := map[string]bool{}
	var links []any
	if json.Unmarshal(me.Links, &links) == nil {
		for _, l := range links {
			if m, ok := l.(map[string]any); ok {
				linked[str(m["to"])] = true
			}
		}
	}
	mineSys := map[string]bool{}
	for _, x := range me.Systems {
		mineSys[x] = true
	}
	// 中文/英文/数字切成 2 字以上的词，与 Python 的 re.findall 近似
	mineWords := words(me.Name + " " + me.OneLine)
	out := []map[string]any{}
	for _, o := range all {
		if o.ID == cid || linked[o.ID] {
			continue
		}
		if strings.TrimSpace(o.Name) == strings.TrimSpace(me.Name) {
			out = append(out, map[string]any{"id": o.ID, "name": o.Name, "oneLine": o.OneLine,
				"score": 10, "why": "同名，可以考虑合并"})
			continue
		}
		score := 0
		why := []string{}
		share := false
		for _, x := range o.Systems {
			if mineSys[x] {
				share = true
			}
		}
		if share {
			score += 4
			why = append(why, "同属一个体系")
		}
		ow := words(o.Name + " " + o.OneLine)
		common := []string{}
		for w := range mineWords {
			if ow[w] && len([]rune(w)) >= 2 {
				common = append(common, w)
			}
		}
		if len(common) > 0 {
			sort.Strings(common)
			if len(common) > 3 {
				score += 3
			} else {
				score += len(common)
			}
			shown := common
			if len(shown) > 2 {
				shown = shown[:2]
			}
			why = append(why, "都提到「"+strings.Join(shown, "、")+"」")
		}
		if score <= 0 {
			continue
		}
		out = append(out, map[string]any{"id": o.ID, "name": o.Name, "oneLine": o.OneLine,
			"score": score, "why": strings.Join(why, "；")})
	}
	sort.SliceStable(out, func(i, j int) bool { return numOf(out[i]["score"]) > numOf(out[j]["score"]) })
	if len(out) > 5 {
		out = out[:5]
	}
	return out
}

// words 切出长度 ≥2 的中英文数字片段。
func words(s string) map[string]bool {
	out := map[string]bool{}
	var cur []rune
	flush := func() {
		if len(cur) >= 2 {
			out[string(cur)] = true
		}
		cur = cur[:0]
	}
	for _, r := range s {
		if (r >= 0x4e00 && r <= 0x9fff) || (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			cur = append(cur, r)
		} else {
			flush()
		}
	}
	flush()
	return out
}

// ---------- 节点注释 / 改写 / 回忆 ----------

func (s *Server) nodeNote(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	rid, nid := str(b["id"]), str(b["nodeId"])
	rec, err := s.Store.ReadTopic(rid)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such topic"})
		return
	}
	spec, _ := rec["spec"].(map[string]any)
	nodes, _ := spec["nodes"].([]any)
	var node map[string]any
	labels := map[string]string{}
	for _, rn := range nodes {
		if m, ok := rn.(map[string]any); ok {
			labels[str(m["id"])] = str(m["label"])
			if str(m["id"]) == nid {
				node = m
			}
		}
	}
	if node == nil {
		writeJSON(w, 404, map[string]any{"error": "no such node"})
		return
	}
	if note, ok := node["note"].(map[string]any); ok && str(note["define"]) != "" {
		writeJSON(w, 200, map[string]any{"ok": true, "node": node, "cached": true})
		return
	}
	ins, outs := []string{}, []string{}
	edges, _ := spec["edges"].([]any)
	for _, re := range edges {
		m, ok := re.(map[string]any)
		if !ok {
			continue
		}
		lbl := labels[str(m["from"])]
		if str(m["to"]) == nid {
			if l := str(m["label"]); l != "" {
				lbl += "（" + l + "）"
			}
			ins = append(ins, lbl)
		}
		if str(m["from"]) == nid {
			lbl2 := labels[str(m["to"])]
			if l := str(m["label"]); l != "" {
				lbl2 += "（" + l + "）"
			}
			outs = append(outs, lbl2)
		}
	}
	page := -1
	steps, _ := spec["steps"].([]any)
	for i, rs := range steps {
		if m, ok := rs.(map[string]any); ok {
			if fs, ok := m["focus"].([]any); ok {
				for _, f := range fs {
					if str(f) == nid {
						page = i
					}
				}
			}
		}
	}
	ctx := ""
	if page >= 0 {
		if st, ok := steps[page].(map[string]any); ok {
			ctx = fmt.Sprintf("\n它出现在第 %d 页，那一页的小结是：%s\n那一页的正文开头：%s",
				page+1, str(st["caption"]), clipRunes(str(st["detail"]), 220))
		}
	}
	up, down := "无（起点）", "无（终点）"
	if len(ins) > 0 {
		up = strings.Join(ins, "、")
	}
	if len(outs) > 0 {
		down = strings.Join(outs, "、")
	}
	ask := fmt.Sprintf("这张图讲的是《%s》，一句话概括：%s。\n现在要注释的节点是「%s」，图上给的大白话是「%s」。\n它的上游：%s\n它的下游：%s%s",
		str(spec["title"]), str(spec["summary"]), str(node["label"]), str(node["plain"]), up, down, ctx)

	raw, err := s.client().Complete(generate.NodeSystem(), ask)
	if err != nil {
		writeJSON(w, 200, map[string]any{"ok": false, "message": "模型没给出可用结果，稍后再点一次"})
		return
	}
	obj, err := parseJSONObject(raw)
	if err != nil {
		writeJSON(w, 200, map[string]any{"ok": false, "message": "模型返回为空"})
		return
	}
	define := clipRunes(strings.TrimSpace(str(obj["define"])), 400)
	role := clipRunes(strings.TrimSpace(str(obj["role"])), 400)
	if define == "" {
		writeJSON(w, 200, map[string]any{"ok": false, "message": "模型返回为空"})
		return
	}
	node["note"] = map[string]any{"define": define, "role": role, "at": float64(time.Now().Unix())}
	if err := s.Store.SaveTopic(rid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "node": node, "cached": false})
}

func (s *Server) rewrite(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	rec, err := s.Store.ReadTopic(str(b["id"]))
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such topic"})
		return
	}
	spec, _ := rec["spec"].(map[string]any)
	steps, _ := spec["steps"].([]any)
	idx := intOf(b["page"])
	if idx < 0 || idx >= len(steps) {
		writeJSON(w, 400, map[string]any{"error": "page out of range"})
		return
	}
	style := strings.ToLower(strings.TrimSpace(str(b["style"])))
	if style != "simpler" && style != "example" && style != "analogy" {
		writeJSON(w, 400, map[string]any{"error": "unknown style"})
		return
	}
	st, _ := steps[idx].(map[string]any)
	old := str(st["detail"])
	pts := []string{}
	if ps, ok := st["points"].([]any); ok {
		for _, p := range ps {
			pts = append(pts, str(p))
		}
	}
	ask := fmt.Sprintf("这一页的小结是：%s\n要点：%s\n现有正文：\n%s",
		str(st["caption"]), strings.Join(pts, "、"), clipRunes(old, 1800))
	raw, err := s.client().Complete(generate.RewriteSystem(), ask)
	if err != nil {
		writeJSON(w, 200, map[string]any{"ok": false, "message": "模型没改出来，稍后再试"})
		return
	}
	newText := strings.TrimSpace(raw)
	if strings.HasPrefix(newText, "```") {
		newText = strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(newText, "```"), "```"))
	}
	if len([]rune(newText)) < 40 {
		writeJSON(w, 200, map[string]any{"ok": false, "message": "改出来的太短，已放弃"})
		return
	}
	st["detail"] = newText
	edits, _ := rec["edits"].([]any)
	edits = append(edits, map[string]any{"at": float64(time.Now().Unix()), "kind": "rewrite",
		"page": idx, "style": style, "before": old})
	rec["edits"] = edits
	if err := s.Store.SaveTopic(str(b["id"]), rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "page": idx, "detail": newText})
}

func (s *Server) recall(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	id := str(b["id"])
	rec, err := s.Store.ReadTopic(id)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such topic"})
		return
	}
	text := strings.TrimSpace(str(b["text"]))
	if len([]rune(text)) > 2000 {
		text = string([]rune(text)[:2000])
	}
	now := time.Now()
	rs, _ := rec["recalls"].([]any)
	rs = append(rs, map[string]any{
		"at":     float64(now.Unix()),
		"atText": now.Format("2006-01-02T15:04:05"),
		"text":   text,
	})
	rec["recalls"] = rs
	if err := s.Store.SaveTopic(id, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "count": len(rs), "chars": len([]rune(text))})
}

// ---------- 导出 ----------

func (s *Server) export(w http.ResponseWriter, r *http.Request) {
	fmtKind := r.URL.Query().Get("fmt")
	if fmtKind == "anki" {
		items, _ := s.Store.ListTopics()
		lines := []string{"#separator:tab", "#html:false", "#columns:front\tback\ttags"}
		for _, t := range items {
			rec, err := s.Store.ReadTopic(t.ID)
			if err != nil {
				continue
			}
			spec, _ := rec["spec"].(map[string]any)
			quiz, _ := spec["quiz"].([]any)
			tags := strings.Join(t.Tags, " ")
			for _, rq := range quiz {
				q, ok := rq.(map[string]any)
				if !ok {
					continue
				}
				front := strings.ReplaceAll(strings.ReplaceAll(str(q["q"]), "\t", " "), "\n", " ")
				back := strings.ReplaceAll(strings.ReplaceAll(str(q["a"]), "\t", " "), "\n", " ")
				if front != "" && back != "" {
					lines = append(lines, front+"\t"+back+"\t"+tags)
				}
			}
		}
		body := strings.Join(lines, "\n") + "\n"
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="vibe-learning-export.txt"`)
		_, _ = w.Write([]byte(body))
		return
	}
	// md：标题 + 摘要 + 分页正文 + 要点 + 自测
	items, _ := s.Store.ListTopics()
	var b strings.Builder
	fmt.Fprintf(&b, "# Vibe-Learning 导出 · %s\n\n", time.Now().Format("2006-01-02"))
	for _, t := range items {
		rec, err := s.Store.ReadTopic(t.ID)
		if err != nil {
			continue
		}
		spec, _ := rec["spec"].(map[string]any)
		if spec == nil {
			continue
		}
		fmt.Fprintf(&b, "# %s\n\n", str(spec["title"]))
		if sm := str(spec["summary"]); sm != "" {
			fmt.Fprintf(&b, "> %s\n\n", sm)
		}
		steps, _ := spec["steps"].([]any)
		for i, rs := range steps {
			st, ok := rs.(map[string]any)
			if !ok {
				continue
			}
			fmt.Fprintf(&b, "## %d. %s\n\n%s\n\n", i+1, str(st["caption"]), str(st["detail"]))
			if ps, ok := st["points"].([]any); ok && len(ps) > 0 {
				for _, p := range ps {
					fmt.Fprintf(&b, "- %s\n", str(p))
				}
				b.WriteString("\n")
			}
		}
		quiz, _ := spec["quiz"].([]any)
		if len(quiz) > 0 {
			b.WriteString("## 自测\n\n")
			for i, rq := range quiz {
				q, ok := rq.(map[string]any)
				if !ok {
					continue
				}
				fmt.Fprintf(&b, "%d. %s\n\n参考答案：%s\n\n", i+1, str(q["q"]), str(q["a"]))
			}
		}
		b.WriteString("\n---\n\n")
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="vibe-learning-export.md"`)
	_, _ = w.Write([]byte(b.String()))
}

// ---------- 设置写入 ----------

func (s *Server) settingsSave(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	cur := s.Store.Settings()
	notes := s.applySettings(cur, b)
	if err := s.Store.SaveSettings(cur); err != nil {
		writeJSON(w, 200, map[string]any{"ok": false, "message": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "settings": cur, "notes": notes})
}

// ranges 对应 Python 的 _RANGES；越界夹到边界并写一条 notes。
var ranges = map[string][2]float64{
	"review.firstInterval.wrong":   {1, 365},
	"review.firstInterval.partial": {1, 365},
	"review.firstInterval.good":    {1, 365},
	"review.growth.partial":        {1.0, 3.0},
	"review.ease.start":            {1.3, 3.0},
	"review.ease.min":              {1.0, 2.5},
	"review.ease.stepPenalty":      {0.0, 0.6},
	"review.ease.stepPartial":      {0.0, 0.6},
	"review.maxInterval":           {1, 3650},
	"review.retention":             {0.70, 0.99},
	"grading.timeout":              {5, 180},
	"generate.timeout":             {20, 600},
}

func (s *Server) applySettings(cur map[string]any, patch map[string]any) []string {
	notes := []string{}
	for k, v := range patch {
		grp, ok := cur[k].(map[string]any)
		if !ok {
			notes = append(notes, "忽略未知设置项 "+k)
			continue
		}
		sub, ok := v.(map[string]any)
		if !ok {
			continue
		}
		for kk, vv := range sub {
			old, exists := grp[kk]
			if !exists {
				notes = append(notes, "忽略 "+k+"."+kk)
				continue
			}
			if sub2, ok := old.(map[string]any); ok {
				if patch2, ok := vv.(map[string]any); ok {
					s.setGroup(cur, k+"."+kk, sub2, patch2, &notes)
				}
				continue
			}
			s.setOne(k+"."+kk, grp, kk, vv, &notes)
		}
	}
	return notes
}

func (s *Server) setGroup(cur map[string]any, path string, grp map[string]any, patch map[string]any, notes *[]string) {
	for k3, v3 := range patch {
		if _, ok := grp[k3]; !ok {
			*notes = append(*notes, "忽略 "+path+"."+k3)
			continue
		}
		s.setOne(path+"."+k3, grp, k3, v3, notes)
	}
}

func (s *Server) setOne(full string, grp map[string]any, key string, val any, notes *[]string) {
	if full == "review.algorithm" {
		a := strings.ToLower(strings.TrimSpace(str(val)))
		if a == "fsrs" || a == "sm2" {
			grp[key] = a
		} else {
			*notes = append(*notes, "review.algorithm 只接受 fsrs/sm2")
		}
		return
	}
	if rng, ok := ranges[full]; ok {
		f, ok2 := toF(val)
		if !ok2 {
			*notes = append(*notes, full+" 不是数字，已忽略")
			return
		}
		// 整型项按整数写回，避免 "1" 变 "1.0" 的抖动
		if rng[0] == float64(int(rng[0])) && rng[1] == float64(int(rng[1])) && !strings.Contains(full, "retention") &&
			!strings.Contains(full, "growth") && !strings.Contains(full, "ease") {
			n := int(f + 0.5)
			if n < int(rng[0]) {
				n = int(rng[0])
			}
			if n > int(rng[1]) {
				n = int(rng[1])
			}
			if float64(n) != f {
				*notes = append(*notes, full+" 超出范围，已夹到 "+strconvItoa(n))
			}
			grp[key] = n
			return
		}
		if f < rng[0] {
			f = rng[0]
		}
		if f > rng[1] {
			f = rng[1]
		}
		grp[key] = f
		return
	}
	grp[key] = val
}

func strconvItoa(n int) string {
	return fmt.Sprintf("%d", n)
}

func numOf(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	}
	return 0
}

var _ = store.ErrMissing

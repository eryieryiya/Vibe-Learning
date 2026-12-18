package api

import (
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"vibe-learning/internal/generate"
)

// 五条理念里的三条落在这里：
//  - 闭卷重建（/api/rebuild）：凭记忆逐页写要点，按页评分、报漏点、低分建疑点
//  - 每页 checkpoint（/api/checkpoint）+ 按错因重讲（/api/reteach）
//  - 讲一遍（/api/lecture）：模型扮外行听众提问并对照骨架报缺口

func stepPoints(st map[string]any) []string {
	out := []string{}
	for _, p := range arrOf(st["points"]) {
		if t := strings.TrimSpace(str(p)); t != "" {
			out = append(out, t)
		}
	}
	return out
}

func gradeUnavailable(page int) map[string]any {
	return map[string]any{"page": page, "unavailable": true, "score": -1, "verdict": "未评",
		"covered": []string{}, "missing": []string{}, "correction": ""}
}

// rebuild：POST /api/rebuild {id, answers:[{page, text}]}
// 每页复用 gradeAnswer（参考=该页要点，上下文=该页正文）；空白页按规则 0 分。
func (s *Server) rebuild(w http.ResponseWriter, r *http.Request) {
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
	steps := arrOf(spec["steps"])
	if len(steps) == 0 {
		writeJSON(w, 400, map[string]any{"error": "no steps"})
		return
	}
	answers := map[int]string{}
	for _, ra := range arrOf(b["answers"]) {
		m, ok := ra.(map[string]any)
		if !ok {
			continue
		}
		p := intOf(m["page"])
		if p >= 0 && p < len(steps) {
			answers[p] = clipRunes(strings.TrimSpace(str(m["text"])), 1200)
		}
	}
	if len(answers) == 0 {
		writeJSON(w, 400, map[string]any{"error": "empty answers"})
		return
	}

	results := map[int]map[string]any{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	sem := make(chan struct{}, 3)
	for p, txt := range answers {
		p, txt := p, txt
		if txt == "" {
			results[p] = map[string]any{"page": p, "score": 0, "verdict": "空白",
				"covered": []string{}, "missing": []string{}, "correction": "没有作答"}
			continue
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			st, _ := steps[p].(map[string]any)
			ref := strings.Join(stepPoints(st), "；")
			if strings.TrimSpace(ref) == "" {
				ref = str(st["detail"])
			}
			q := fmt.Sprintf("第%d页「%s」：用自己的话讲清这一页的来龙去脉与关键点。", p+1, str(st["caption"]))
			g := s.gradeAnswer(q, ref, str(st["detail"]), txt)
			if g == nil {
				g = gradeUnavailable(p)
			}
			g["page"] = p
			mu.Lock()
			results[p] = g
			mu.Unlock()
		}()
	}
	wg.Wait()

	pages := []int{}
	for p := range answers {
		pages = append(pages, p)
	}
	sort.Ints(pages)
	list := make([]any, 0, len(pages))
	sum, maxScore, failed, answered, unavailable := 0, 0, 0, 0, 0
	for _, p := range pages {
		g := results[p]
		list = append(list, g)
		score := intOf(g["score"])
		if b, _ := g["unavailable"].(bool); b {
			unavailable++
			continue
		}
		answered++
		sum += score
		maxScore += 3
		if score <= 1 {
			failed++
		}
	}
	if answered == 0 && unavailable > 0 {
		writeJSON(w, 200, map[string]any{"ok": false, "error": "grading_unavailable",
			"message": "评分模型暂时不可用，已保留你的作答，稍后再试"})
		return
	}

	now := float64(time.Now().Unix())
	for _, p := range pages {
		g := results[p]
		if b, _ := g["unavailable"].(bool); b {
			continue
		}
		if intOf(g["score"]) > 1 {
			continue
		}
		miss := make([]string, 0, 3)
		for _, m := range arrOf(g["missing"]) {
			miss = append(miss, str(m))
		}
		txt := fmt.Sprintf("闭卷重建第%d页没讲清（%s）", p+1, g["verdict"])
		if len(miss) > 0 {
			txt += "，漏了：" + strings.Join(miss, "、")
		}
		s.addDoubt(tid, txt, "rebuild", p)
	}

	// addDoubt 会自己读写话题，这里重读一次再追加 rebuilds，避免覆盖疑点
	if rec2, err := s.Store.ReadTopic(tid); err == nil {
		rs := append(arrOf(rec2["rebuilds"]), map[string]any{
			"at": now, "pages": list,
			"total": map[string]any{"score": sum, "max": maxScore, "failed": failed, "answered": answered},
		})
		rec2["rebuilds"] = rs
		rec2["updatedAt"] = now
		if err := s.Store.SaveTopic(tid, rec2); err != nil {
			writeJSON(w, 500, map[string]any{"error": err.Error()})
			return
		}
	}

	writeJSON(w, 200, map[string]any{"ok": true, "id": tid, "at": now, "pages": list,
		"total": map[string]any{"score": sum, "max": maxScore, "failed": failed, "answered": answered}})
}

// checkpoint：POST /api/checkpoint {id, page, answer}
func (s *Server) checkpoint(w http.ResponseWriter, r *http.Request) {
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
	steps := arrOf(spec["steps"])
	p := intOf(b["page"])
	if p < 0 || p >= len(steps) {
		writeJSON(w, 400, map[string]any{"error": "page out of range"})
		return
	}
	answer := clipRunes(strings.TrimSpace(str(b["answer"])), 600)
	if answer == "" {
		writeJSON(w, 400, map[string]any{"error": "empty answer"})
		return
	}
	st, _ := steps[p].(map[string]any)
	ref := strings.Join(stepPoints(st), "；")
	if strings.TrimSpace(ref) == "" {
		ref = str(st["detail"])
	}
	q := fmt.Sprintf("第%d页「%s」：这一页在讲什么？抓住了哪几个关键点？", p+1, str(st["caption"]))
	g := s.gradeAnswer(q, ref, str(st["detail"]), answer)
	if g == nil {
		writeJSON(w, 200, map[string]any{"ok": false, "error": "grading_unavailable",
			"message": "评分模型暂时不可用，答案已保留，稍后再试"})
		return
	}
	now := float64(time.Now().Unix())
	if rec2, err := s.Store.ReadTopic(tid); err == nil {
		cps := append(arrOf(rec2["checkpoints"]), map[string]any{
			"page": p, "score": intOf(g["score"]), "verdict": str(g["verdict"]), "at": now,
		})
		rec2["checkpoints"] = cps
		rec2["updatedAt"] = now
		_ = s.Store.SaveTopic(tid, rec2)
	}
	out := map[string]any{"ok": true, "page": p, "at": now}
	for _, k := range []string{"score", "verdict", "covered", "missing", "correction"} {
		out[k] = g[k]
	}
	writeJSON(w, 200, out)
}

// reteach：POST /api/reteach {id, page, missing:[]}
// 按「闭卷检验漏掉的内容」只重写这一页正文（复用 rewriteDetails 的改写通道）。
func (s *Server) reteach(w http.ResponseWriter, r *http.Request) {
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
	steps := arrOf(spec["steps"])
	p := intOf(b["page"])
	if p < 0 || p >= len(steps) {
		writeJSON(w, 400, map[string]any{"error": "page out of range"})
		return
	}
	st, _ := steps[p].(map[string]any)
	miss := []string{}
	for _, m := range arrOf(b["missing"]) {
		if t := clipRunes(strings.TrimSpace(str(m)), 60); t != "" {
			miss = append(miss, t)
		}
	}
	advice := "学习者在闭卷检验这一页时没有讲清"
	if len(miss) > 0 {
		advice += "这些内容：" + strings.Join(miss, "、") + "。请把它们讲透、讲具体"
	} else {
		advice += "这一页的整体机制。请换一种更具体的讲法，多给因果与例子"
	}
	advice += "；只重写这一页，不新增概念，不用套话开头。"
	if !s.rewriteDetails(spec, advice, []int{p}) {
		writeJSON(w, 200, map[string]any{"ok": false, "message": "模型没给出可用结果，稍后再试"})
		return
	}
	if rec2, err := s.Store.ReadTopic(tid); err == nil {
		eds := append(arrOf(rec2["edits"]), map[string]any{"at": float64(time.Now().Unix()),
			"kind": "reteach", "page": p, "missing": miss})
		rec2["edits"] = eds
		rec2["spec"] = spec
		rec2["updatedAt"] = float64(time.Now().Unix())
		if err := s.Store.SaveTopic(tid, rec2); err != nil {
			writeJSON(w, 500, map[string]any{"error": err.Error()})
			return
		}
	}
	writeJSON(w, 200, map[string]any{"ok": true, "page": p, "detail": str(st["detail"])})
}

// lecture：POST /api/lecture {id, text}
// 模型扮外行听众：读学生的讲解，提 1–2 个追问并对照骨架报缺口；缺口写入疑点（source=lecture）。
func (s *Server) lecture(w http.ResponseWriter, r *http.Request) {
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
	text := clipRunes(strings.TrimSpace(str(b["text"])), 4000)
	if len([]rune(text)) < 20 {
		writeJSON(w, 400, map[string]any{"error": "too short", "message": "至少写 20 个字再讲"})
		return
	}
	spec, _ := rec["spec"].(map[string]any)
	steps := arrOf(spec["steps"])
	outline := []string{}
	for i, rs := range steps {
		st, ok := rs.(map[string]any)
		if !ok {
			continue
		}
		pts := stepPoints(st)
		line := fmt.Sprintf("第%d页「%s」", i+1, str(st["caption"]))
		if len(pts) > 0 {
			line += "要点：" + strings.Join(pts, "；")
		}
		outline = append(outline, line)
	}
	prompt := fmt.Sprintf("主题：%s\n学生回答的原问题：%s\n\n参考骨架（学生看不到）：\n%s\n\n学生的讲解：\n%s",
		str(spec["title"]), str(rec["question"]), strings.Join(outline, "\n"), text)

	parse := func(raw string) (map[string]any, bool) {
		d, err := parseJSONObject(raw)
		if err != nil {
			return nil, false
		}
		if _, ok := d["questions"]; !ok {
			if _, ok2 := d["gaps"]; !ok2 {
				return nil, false
			}
		}
		return d, true
	}
	raw, err := s.client().Complete(generate.LectureSystem(), prompt)
	var data map[string]any
	if err == nil {
		if d, okp := parse(raw); okp {
			data = d
		}
	}
	if data == nil {
		raw2, err2 := s.client().Complete(generate.LectureSystem(), prompt+"\n\n上次输出无法解析。请只输出 {\"questions\":[...],\"gaps\":[{\"page\":1,\"point\":\"...\"}]} 这个 JSON。")
		if err2 == nil {
			if d, okp := parse(raw2); okp {
				data = d
			}
		}
	}
	if data == nil {
		writeJSON(w, 200, map[string]any{"ok": false, "error": "upstream_unavailable",
			"message": "听众模型没给出可用结果，你的讲解已保留，稍后可重试"})
		return
	}

	questions := []string{}
	for _, q := range arrOf(data["questions"]) {
		if len(questions) >= 2 {
			break
		}
		if t := clipRunes(strings.TrimSpace(str(q)), 60); t != "" {
			questions = append(questions, t)
		}
	}
	gaps := []any{}
	for _, g := range arrOf(data["gaps"]) {
		m, ok := g.(map[string]any)
		if !ok || len(gaps) >= 3 {
			continue
		}
		point := clipRunes(strings.TrimSpace(str(m["point"])), 60)
		if point == "" {
			continue
		}
		page := intOf(m["page"]) - 1
		if page < 0 {
			page = 0
		}
		if page >= len(steps) {
			page = len(steps) - 1
		}
		if page < 0 {
			page = 0
		}
		gaps = append(gaps, map[string]any{"page": page, "point": point})
	}
	now := float64(time.Now().Unix())
	for _, g := range gaps {
		gm, _ := g.(map[string]any)
		s.addDoubt(tid, fmt.Sprintf("讲一遍听众指出第%d页有缺口：%s", intOf(gm["page"])+1, str(gm["point"])), "lecture", intOf(gm["page"]))
	}
	qsAny := make([]any, len(questions))
	for i, q := range questions {
		qsAny[i] = q
	}
	if rec2, err := s.Store.ReadTopic(tid); err == nil {
		lcs := append(arrOf(rec2["lectures"]), map[string]any{
			"at": now, "text": clipRunes(text, 1200), "questions": qsAny, "gaps": gaps,
		})
		rec2["lectures"] = lcs
		rec2["updatedAt"] = now
		_ = s.Store.SaveTopic(tid, rec2)
	}
	writeJSON(w, 200, map[string]any{"ok": true, "at": now, "questions": qsAny, "gaps": gaps})
	}


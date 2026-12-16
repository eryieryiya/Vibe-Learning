package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"time"

	"vibe-learning/internal/generate"
)

// ---------- 意图与精简版 ----------

var (
	intentNew    = regexp.MustCompile(`^(?:重新画|重画|新话题|换个话题|另起一篇|换一篇)\s*[：:]\s*`)
	intentFollow = regexp.MustCompile(`^(?:追问|接着问|顺着问|继续说)\s*[：:]\s*`)
)

func splitIntent(text string) (string, string) {
	raw := strings.TrimSpace(text)
	if m := intentNew.FindStringIndex(raw); m != nil {
		return strings.TrimSpace(raw[m[1]:]), "new"
	}
	if m := intentFollow.FindStringIndex(raw); m != nil {
		return strings.TrimSpace(raw[m[1]:]), "follow"
	}
	return raw, ""
}

func compactSpec(spec map[string]any) map[string]any {
	out := map[string]any{"title": spec["title"], "summary": spec["summary"]}
	if ts, ok := spec["tags"].([]any); ok {
		out["tags"] = ts
	} else {
		out["tags"] = []any{}
	}
	nodes := []any{}
	if ns, ok := spec["nodes"].([]any); ok {
		for _, rn := range ns {
			n, ok := rn.(map[string]any)
			if !ok {
				continue
			}
			nodes = append(nodes, map[string]any{"id": n["id"], "label": n["label"], "plain": n["plain"], "rank": n["rank"]})
		}
	}
	out["nodes"] = nodes
	edges := []any{}
	if es, ok := spec["edges"].([]any); ok {
		for _, re := range es {
			e, ok := re.(map[string]any)
			if !ok {
				continue
			}
			edges = append(edges, map[string]any{"from": e["from"], "to": e["to"], "label": e["label"]})
		}
	}
	out["edges"] = edges
	steps := []any{}
	if ss, ok := spec["steps"].([]any); ok {
		for _, rs := range ss {
			st, ok := rs.(map[string]any)
			if !ok {
				continue
			}
			steps = append(steps, map[string]any{"caption": st["caption"], "focus": st["focus"]})
		}
	}
	out["steps"] = steps
	return out
}

func cleanLabel(x any, capN int) string {
	return clipRunes(strings.TrimSpace(str(x)), capN)
}

func normToneGo(t any) string {
	s := str(t)
	if s == "main" || s == "input" || s == "output" || s == "warn" {
		return s
	}
	return "main"
}

// ---------- 补丁校验与合并 ----------

func validatePatch(patch, spec map[string]any) (string, string) {
	if b, ok := patch["outOfScope"].(bool); ok && b {
		n := str(patch["note"])
		if n == "" {
			n = "超出这张图的范围"
		}
		return "out_of_scope", n
	}
	adds := len(arrOf(patch["addNodes"]))
	newSteps := len(arrOf(patch["addSteps"]))
	upd := len(arrOf(patch["updateSteps"])) + len(arrOf(patch["updateNodes"]))
	if adds == 0 && newSteps == 0 && upd == 0 {
		if cd := str(patch["chatDetail"]); cd != "" {
			return "chat_only", cd
		}
		return "chat_only", str(patch["note"])
	}
	existing := len(arrOf(spec["nodes"]))
	if existing >= 4 && float64(adds+upd)/float64(existing) > 0.5 {
		return "too_big", "这次改动超过现有图的一半，建议新开一篇"
	}
	return "ok", ""
}

func arrOf(v any) []any {
	if a, ok := v.([]any); ok {
		return a
	}
	return nil
}

func mergePatch(spec, patch map[string]any, turnID string) (map[string]any, map[string]any) {
	info := map[string]any{"addedNodes": []any{}, "addedEdges": 0, "addedSteps": []any{},
		"updatedNodes": []any{}, "updatedSteps": []any{}, "warnings": []any{}, "edits": []any{}}
	nodes := arrOf(spec["nodes"])
	edges := arrOf(spec["edges"])
	steps := arrOf(spec["steps"])
	ids := map[string]bool{}
	for _, rn := range nodes {
		if n, ok := rn.(map[string]any); ok {
			ids[str(n["id"])] = true
		}
	}
	warn := func(s string) {
		info["warnings"] = append(info["warnings"].([]any), s)
	}

	for i, rn := range arrOf(patch["addNodes"]) {
		if i >= 3 {
			break
		}
		n, ok := rn.(map[string]any)
		if !ok {
			continue
		}
		idRe := regexp.MustCompile(`[^0-9a-zA-Z_-]`)
		nid := clipRunes(idRe.ReplaceAllString(str(n["id"]), ""), 16)
		if nid == "" {
			nid = fmt.Sprintf("n%d", len(nodes)+1)
		}
		for ids[nid] {
			nid += "_2"
		}
		ids[nid] = true
		rank := 0
		if f, ok := toF(n["rank"]); ok {
			rank = int(f)
			if rank < 0 {
				rank = 0
			}
			if rank > 7 {
				rank = 7
			}
		}
		label := cleanLabel(n["label"], 12)
		if label == "" {
			label = nid
		}
		node := map[string]any{"id": nid, "label": label, "plain": cleanLabel(n["plain"], 20),
			"rank": rank, "tone": normToneGo(n["tone"]), "origin": turnID}
		nodes = append(nodes, node)
		info["addedNodes"] = append(info["addedNodes"].([]any), nid)
	}

	for i, re := range arrOf(patch["addEdges"]) {
		if i >= 8 {
			break
		}
		e, ok := re.(map[string]any)
		if !ok {
			continue
		}
		a, b := str(e["from"]), str(e["to"])
		if ids[a] && ids[b] && a != b {
			edges = append(edges, map[string]any{"from": a, "to": b, "label": cleanLabel(e["label"], 16)})
			info["addedEdges"] = intOf(info["addedEdges"]) + 1
		} else {
			warn(fmt.Sprintf("丢弃悬空连线 %s→%s", a, b))
		}
	}

	findNode := func(id string) map[string]any {
		for _, rn := range nodes {
			if n, ok := rn.(map[string]any); ok && str(n["id"]) == id {
				return n
			}
		}
		return nil
	}

	for i, ru := range arrOf(patch["updateNodes"]) {
		if i >= 4 {
			break
		}
		u, ok := ru.(map[string]any)
		if !ok {
			continue
		}
		node := findNode(str(u["id"]))
		if node == nil {
			warn("要改的节点不存在")
			continue
		}
		if str(node["editedBy"]) == "user" {
			warn(fmt.Sprintf("「%s」是你手改过的，已跳过", str(node["label"])))
			continue
		}
		if str(u["label"]) != "" {
			node["label"] = cleanLabel(u["label"], 12)
		}
		if str(u["plain"]) != "" {
			node["plain"] = cleanLabel(u["plain"], 20)
		}
		info["updatedNodes"] = append(info["updatedNodes"].([]any), node["id"])
	}

	for i, ru := range arrOf(patch["updateSteps"]) {
		if i >= 4 {
			break
		}
		u, ok := ru.(map[string]any)
		if !ok {
			continue
		}
		idx := intOf(u["index"])
		if idx < 0 || idx >= len(steps) {
			warn("要改的页不存在")
			continue
		}
		st, _ := steps[idx].(map[string]any)
		if st == nil {
			continue
		}
		if str(st["editedBy"]) == "user" {
			warn(fmt.Sprintf("第 %d 页你手改过，已跳过", idx+1))
			continue
		}
		newDetail := clipRunes(strings.TrimSpace(str(u["detail"])), 900)
		if newDetail != "" && newDetail != str(st["detail"]) {
			reason := str(u["reason"])
			if reason == "" {
				reason = "追问指出"
			}
			info["edits"] = append(info["edits"].([]any), map[string]any{
				"stepIndex": idx, "before": clipRunes(str(st["detail"]), 1200),
				"after": clipRunes(newDetail, 1200), "reason": clipRunes(reason, 120)})
			st["detail"] = newDetail
			info["updatedSteps"] = append(info["updatedSteps"].([]any), idx)
		}
	}

	addedNodes := info["addedNodes"].([]any)
	for i, rs := range arrOf(patch["addSteps"]) {
		if i >= 3 {
			break
		}
		st, ok := rs.(map[string]any)
		if !ok {
			continue
		}
		focus := []any{}
		for _, f := range arrOf(st["focus"]) {
			if ids[str(f)] && len(focus) < 6 {
				focus = append(focus, f)
			}
		}
		if len(focus) == 0 {
			for i2, an := range addedNodes {
				if i2 >= 2 {
					break
				}
				focus = append(focus, an)
			}
		}
		if len(focus) == 0 {
			warn("新增页没有有效 focus，已跳过")
			continue
		}
		pts := []any{}
		for _, p := range arrOf(st["points"]) {
			s := str(p)
			if strings.TrimSpace(s) != "" && len(pts) < 5 {
				pts = append(pts, clipRunes(s, 40))
			}
		}
		steps = append(steps, map[string]any{"caption": cleanLabel(st["caption"], 80), "focus": focus,
			"detail": clipRunes(str(st["detail"]), 900), "points": pts, "turn": turnID})
		info["addedSteps"] = append(info["addedSteps"].([]any), len(steps)-1)
	}

	spec["nodes"] = nodes
	spec["edges"] = edges
	spec["steps"] = steps
	return spec, info
}

// ---------- R2 追问 ----------

// askFollowup 返回 (响应对象, 错误串)。错误串非空表示 404。
func (s *Server) askFollowup(tid, question string, forceFollow bool) (map[string]any, string) {
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		return nil, "no such topic"
	}
	spec, _ := rec["spec"].(map[string]any)
	if len(arrOf(spec["steps"])) == 0 {
		return nil, "这篇还没有图"
	}
	turnID := fmt.Sprintf("t%d", len(arrOf(rec["turns"]))+1)
	js, _ := json.Marshal(compactSpec(spec))
	prompt := "已有的图如下（JSON）：\n" + string(js) + "\n\n学生的追问：" + question
	if forceFollow {
		prompt += "\n\n（学生明确说了这是追问，要留在这张图里：不要输出 outOfScope。确实超出这张图的部分，就用 chatDetail 写文字回答，图只补真正相关的节点。）"
	}
	system := generate.FollowupSystem()
	raw, err := s.client().Complete(system, prompt)
	if err != nil {
		return map[string]any{"kind": "error", "message": "追问失败，再试一次"}, ""
	}
	patch, perr := parseJSONObject(raw)
	if perr != nil {
		raw2, err2 := s.client().Complete(system, prompt+"\n\n（你上一次的输出不是合法 JSON。请只输出一个 JSON 对象。）")
		if err2 != nil {
			return map[string]any{"kind": "error", "message": "追问失败，再试一次"}, ""
		}
		patch, perr = parseJSONObject(raw2)
	}
	if perr != nil || patch == nil {
		return map[string]any{"kind": "error", "message": "模型这次没给出可用的改动，再问一次"}, ""
	}
	kind, msg := validatePatch(patch, spec)
	turns := arrOf(rec["turns"])
	if (kind == "out_of_scope" || kind == "too_big") && forceFollow {
		text := strings.TrimSpace(str(patch["chatDetail"]))
		if text == "" {
			text = strings.TrimSpace(str(patch["note"]))
		}
		if text == "" {
			text = strings.TrimSpace(msg)
		}
		head := "这一问超出这张图的范围，"
		if kind == "too_big" {
			head = "这次改动超过现有图的一半，"
		}
		if text == "" {
			text = "（模型没给出文字内容）"
		}
		answer := head + "按你的要求留在这篇，只做文字回答。\n\n" + text
		turns = append(turns, map[string]any{"id": turnID, "q": question, "at": float64(time.Now().Unix()),
			"kind": "chat", "answer": clipRunes(answer, 2000), "forcedFollow": true})
		rec["turns"] = turns
		s.Store.SaveTopic(tid, rec)
		return map[string]any{"kind": "chat", "turnId": turnID, "answer": answer, "note": "按追问处理，未动图"}, ""
	}
	if kind == "out_of_scope" || kind == "too_big" {
		return map[string]any{"kind": kind, "message": msg}, ""
	}
	if kind == "chat_only" {
		turns = append(turns, map[string]any{"id": turnID, "q": question, "at": float64(time.Now().Unix()),
			"kind": "chat", "answer": clipRunes(msg, 2000)})
		rec["turns"] = turns
		s.Store.SaveTopic(tid, rec)
		return map[string]any{"kind": "chat", "turnId": turnID, "answer": msg, "note": str(patch["note"])}, ""
	}
	newSpec, info := mergePatch(spec, patch, turnID)
	now := float64(time.Now().Unix())
	rec["spec"] = newSpec
	rec["updatedAt"] = now
	turns = append(turns, map[string]any{"id": turnID, "q": question, "at": now, "kind": "patch",
		"patch": patch, "addedNodes": info["addedNodes"], "addedSteps": info["addedSteps"], "note": str(patch["note"])})
	rec["turns"] = turns
	edits := arrOf(rec["edits"])
	for _, re := range arrOf(info["edits"]) {
		if e, ok := re.(map[string]any); ok {
			e["at"] = now
			e["source"] = "turn"
			e["turnId"] = turnID
			edits = append(edits, e)
		}
	}
	if len(edits) > 0 {
		rec["edits"] = edits
	}
	s.Store.SaveTopic(tid, rec)
	return map[string]any{"kind": "patch", "turnId": turnID, "spec": newSpec, "info": info, "note": str(patch["note"])}, ""
}

// ---------- Q2 补详解 ----------

func (s *Server) expand(w http.ResponseWriter, r *http.Request) {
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
	skNodes := []any{}
	for _, rn := range arrOf(spec["nodes"]) {
		if n, ok := rn.(map[string]any); ok {
			skNodes = append(skNodes, map[string]any{"id": n["id"], "label": n["label"], "plain": n["plain"]})
		}
	}
	skEdges := []any{}
	for _, re := range arrOf(spec["edges"]) {
		if e, ok := re.(map[string]any); ok {
			skEdges = append(skEdges, map[string]any{"from": e["from"], "to": e["to"], "label": e["label"]})
		}
	}
	skSteps := []any{}
	for _, rs := range arrOf(spec["steps"]) {
		if st, ok := rs.(map[string]any); ok {
			skSteps = append(skSteps, map[string]any{"caption": st["caption"], "focus": st["focus"]})
		}
	}
	skeleton := map[string]any{"title": spec["title"], "summary": spec["summary"],
		"nodes": skNodes, "edges": skEdges, "steps": skSteps}
	js, _ := json.Marshal(skeleton)
	ask := fmt.Sprintf("下面这张讲解图的骨架已经定好，不要改动节点、连线与分页，只把每一页的正文补出来，并出题。\n"+
		"只输出 JSON：{\"steps\": [{\"detail\": \"150-320 字，讲因果与易错点\", \"points\": [\"要点短语\"]}], "+
		"\"quiz\": [{\"q\": \"问机制的问题\", \"a\": \"参考答案\"}]}\n"+
		"steps 的条数必须与骨架里的 steps 一一对应（顺序相同，共 %d 条）。\n骨架：", len(skSteps)) + string(js)

	raw, err := s.client().Complete(generate.System(nil), ask)
	if err != nil {
		writeJSON(w, 200, map[string]any{"error": "expand_failed", "message": "补详解失败了，再试一次"})
		return
	}
	data, err := parseJSONObject(raw)
	if err != nil {
		writeJSON(w, 200, map[string]any{"error": "expand_failed", "message": "补详解失败了，再试一次"})
		return
	}
	newSteps := arrOf(data["steps"])
	for i, rs := range arrOf(spec["steps"]) {
		st, ok := rs.(map[string]any)
		if !ok {
			continue
		}
		var add map[string]any
		if i < len(newSteps) {
			add, _ = newSteps[i].(map[string]any)
		}
		if add != nil {
			if d := str(add["detail"]); d != "" {
				st["detail"] = clipRunes(d, 900)
			} else if _, has := st["detail"]; !has {
				st["detail"] = ""
			}
			if pts, ok := add["points"].([]any); ok && len(pts) > 0 {
				out := []any{}
				for _, p := range pts {
					ps := strings.TrimSpace(str(p))
					if ps != "" && len(out) < 5 {
						out = append(out, clipRunes(ps, 40))
					}
				}
				st["points"] = out
			} else if _, has := st["points"]; !has {
				st["points"] = []any{}
			}
		} else {
			if _, has := st["detail"]; !has {
				st["detail"] = ""
			}
			if _, has := st["points"]; !has {
				st["points"] = []any{}
			}
		}
	}
	quiz := []any{}
	for _, rq := range arrOf(data["quiz"]) {
		if len(quiz) >= 6 {
			break
		}
		q, ok := rq.(map[string]any)
		if !ok {
			continue
		}
		qq, aa := strings.TrimSpace(str(q["q"])), strings.TrimSpace(str(q["a"]))
		if qq != "" && aa != "" {
			quiz = append(quiz, map[string]any{"q": clipRunes(qq, 120), "a": clipRunes(aa, 500)})
		}
	}
	if len(quiz) > 0 {
		spec["quiz"] = quiz
	}
	rec["spec"] = spec
	rec["expandedAt"] = float64(time.Now().Unix())
	if err := s.Store.SaveTopic(tid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "steps": len(newSteps), "quiz": len(quiz), "id": rec["id"]})
}

// ---------- Q3 文风重写 ----------

var styleBans = [][2]string{
	{`不是[^。；\n]{2,24}而是`, "翻案腔（不是…而是）"},
	{`不在于[^。；\n]{2,24}而在于`, "翻案腔（不在于…而在于）"},
	{`你以为[^。；\n]{2,24}其实`, "翻案腔（你以为…其实）"},
	{`表面[^。；\n]{2,24}实际`, "翻案腔（表面…实际）"},
	{`与其说[^。；\n]{2,24}不如说`, "翻案腔（与其说…不如说）"},
	{`不是[^。；\n]{1,24}[，,]?\s*(?:而是|是)`, "翻案腔变体（不是A，是B）"},
	{`不[删改变增减][^。；\n]{0,12}[，,]\s*(?:它|这|那)`, "翻案腔变体（不X，它改的是Y）"},
}

var styleWords = []string{"值得注意的是", "需要指出的是", "换句话说", "本质上", "真正的问题在于",
	"说白了", "先说结论", "综上所述", "总而言之", "更深一层", "还有一层",
	"赋能", "抓手", "底层逻辑", "颗粒度", "生态位", "显著提升", "让我们"}

var styleDashes = []string{"——", "—", "–"}

var (
	reLifeless = regexp.MustCompile(`(?:图表|图|数据|节点|系统|卡片|代码|算法|流程|文字)[^。；\n]{0,4}?(?:告诉|负责|邀请|留给|带着|说话|想|讲)`)
	reColon    = regexp.MustCompile(`(总结|核心|一句话)[^。\n]{0,6}[:：]`)
	reSent     = regexp.MustCompile(`[^。！？\n]{12,}`)
	reClause   = regexp.MustCompile(`[，、；]`)
)

type sh struct{ kind, text string }

func langLint(text string) []sh {
	out := []sh{}
	if text == "" {
		return out
	}
	for _, m := range reLifeless.FindAllString(text, -1) {
		out = append(out, sh{"死物拟人", clipRunes(m, 24)})
	}
	for _, w := range []string{"咱", "别急", "其实吧", "说白了", "搞定", "弄", "咋", "啥", "嘛", "呀", "呗", "一点儿", "你看", "你懂的"} {
		if strings.Contains(text, w) {
			out = append(out, sh{"口语", w})
		}
	}
	// Go 的 RE2 不支持环视：逐个「得」看后一个字，按 Python 的两条规则分流
	deiNext := "先靠用看想要学做加改拆算认跑写讲记把"
	deNext := "出到分知以体益当罪失手了"
	rs := []rune(text)
	for i, r := range rs {
		if r != '得' {
			continue
		}
		if i+1 < len(rs) {
			nx := string(rs[i+1])
			if strings.Contains(deiNext, nx) {
				out = append(out, sh{"得(děi)", "得"})
				continue
			}
			if strings.Contains(deNext, nx) {
				continue
			}
		}
		out = append(out, sh{"得字", "得"})
	}
	return out
}

func styleHits(text string) []sh {
	if text == "" {
		return nil
	}
	hits := langLint(text)
	for _, b := range styleBans {
		re := regexp.MustCompile(b[0])
		for _, m := range re.FindAllString(text, -1) {
			hits = append(hits, sh{b[1], clipRunes(m, 26)})
		}
	}
	for _, w := range styleWords {
		if strings.Contains(text, w) {
			hits = append(hits, sh{"路标词/黑话", w})
		}
	}
	for _, ch := range styleDashes {
		if strings.Contains(text, ch) {
			hits = append(hits, sh{"破折号", ch})
		}
	}
	for _, m := range reColon.FindAllString(text, -1) {
		hits = append(hits, sh{"提示性冒号", clipRunes(m, 18)})
	}
	for _, sent := range reSent.FindAllString(text, -1) {
		parts := reClause.Split(sent, -1)
		clauses := []string{}
		for _, p := range parts {
			p = strings.TrimSpace(p)
			if p != "" {
				clauses = append(clauses, p)
			}
		}
		if len(clauses) >= 3 {
			heads := map[string]bool{}
			for _, c := range clauses {
				r := []rune(c)
				if len(r) >= 2 {
					heads[string(r[:2])] = true
				}
			}
			if len(heads) == 1 {
				hits = append(hits, sh{"三项排比", clipRunes(sent, 26)})
			}
		}
	}
	return hits
}

func specStyleHits(spec map[string]any) []sh {
	parts := []string{str(spec["title"]), str(spec["summary"])}
	for _, rs := range arrOf(spec["steps"]) {
		if st, ok := rs.(map[string]any); ok {
			parts = append(parts, str(st["detail"]))
			for _, p := range arrOf(st["points"]) {
				parts = append(parts, str(p))
			}
		}
	}
	for _, rq := range arrOf(spec["quiz"]) {
		if q, ok := rq.(map[string]any); ok {
			parts = append(parts, str(q["a"]))
		}
	}
	return styleHits(strings.Join(parts, "\n"))
}

func stepStyleHits(step map[string]any) []sh {
	pts := []string{}
	for _, p := range arrOf(step["points"]) {
		pts = append(pts, str(p))
	}
	return styleHits(str(step["detail"]) + "\n" + strings.Join(pts, "\n"))
}

func (s *Server) rewriteDetails(spec map[string]any, advice string, idx []int) bool {
	steps := arrOf(spec["steps"])
	details := []string{}
	valid := []int{}
	for _, i := range idx {
		if i >= 0 && i < len(steps) {
			st, _ := steps[i].(map[string]any)
			details = append(details, str(st["detail"]))
			valid = append(valid, i)
		}
	}
	if len(valid) == 0 {
		return false
	}
	js, _ := json.Marshal(map[string]any{"details": details})
	prompt := "按规则改写下面这些段落：\n" + string(js)
	if advice != "" {
		prompt += "\n\n上一版还有这些问题，这次必须彻底改掉：" + advice
	}
	raw, err := s.client().Complete(generate.StyleFixSystem(), prompt)
	if err != nil {
		return false
	}
	data, err := parseJSONObject(raw)
	if err != nil {
		return false
	}
	newArr := arrOf(data["details"])
	wrote := false
	for pos, i := range valid {
		if pos < len(newArr) {
			if txt, ok := newArr[pos].(string); ok && len([]rune(txt)) >= 50 {
				st, _ := steps[i].(map[string]any)
				st["detail"] = txt
				if str(st["editedBy"]) == "" {
					st["editedBy"] = "style"
				}
				wrote = true
			}
		}
	}
	return wrote
}

func (s *Server) restyle(w http.ResponseWriter, r *http.Request) {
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
	before := len(specStyleHits(spec))
	if before == 0 {
		writeJSON(w, 200, map[string]any{"ok": true, "changed": false, "before": 0, "after": 0})
		return
	}
	best, advice := before, ""
	hitIdx := []int{}
	for i, rs := range arrOf(spec["steps"]) {
		if st, ok := rs.(map[string]any); ok && len(stepStyleHits(st)) > 0 {
			hitIdx = append(hitIdx, i)
		}
	}
	for round := 0; round < 2; round++ {
		if !s.rewriteDetails(spec, advice, hitIdx) {
			if round == 0 {
				writeJSON(w, 200, map[string]any{"ok": false, "message": "改写失败，再试一次"})
				return
			}
			break
		}
		now := len(specStyleHits(spec))
		if now == 0 || now >= best {
			break
		}
		best = now
		set := map[string]bool{}
		for _, h := range specStyleHits(spec) {
			set[h.kind] = true
		}
		keys := make([]string, 0, len(set))
		for k := range set {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		advice = strings.Join(keys, "、")
	}
	after := len(specStyleHits(spec))
	items := []any{}
	seen := map[string]bool{}
	for _, h := range specStyleHits(spec) {
		if !seen[h.kind] && len(items) < 6 {
			seen[h.kind] = true
			items = append(items, h.kind)
		}
	}
	spec["style"] = map[string]any{"hits": after, "before": before, "fixed": true, "items": items}
	rec["spec"] = spec
	edits := arrOf(rec["edits"])
	edits = append(edits, map[string]any{"at": float64(time.Now().Unix()), "kind": "style",
		"before": before, "after": after})
	rec["edits"] = edits
	if err := s.Store.SaveTopic(tid, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "changed": true, "before": before, "after": after, "spec": spec})
}

// ---------- Q4 疑点自动核查 ----------

func doubtContext(rec, doubt map[string]any) map[string]any {
	spec, _ := rec["spec"].(map[string]any)
	steps := arrOf(spec["steps"])
	terms := []any{}
	for _, rn := range arrOf(spec["nodes"]) {
		if n, ok := rn.(map[string]any); ok && len(terms) < 10 {
			terms = append(terms, n["label"])
		}
	}
	pages := []any{}
	for i, rs := range steps {
		st, _ := rs.(map[string]any)
		pages = append(pages, map[string]any{"n": i + 1, "caption": st["caption"], "detail": clipRunes(str(st["detail"]), 600)})
	}
	ctx := map[string]any{"title": spec["title"], "summary": spec["summary"], "terms": terms, "pages": pages}
	if pg, ok := doubt["page"].(float64); ok {
		p := int(pg)
		if p >= 1 && p <= len(steps) {
			ctx["target_page"] = p
		}
	}
	return ctx
}

func (s *Server) resolveOne(tid, did string) map[string]any {
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		return map[string]any{"ok": false, "error": "no such topic"}
	}
	doubts := arrOf(rec["doubts"])
	var doubt map[string]any
	for _, rd := range doubts {
		if d, ok := rd.(map[string]any); ok && str(d["id"]) == did {
			doubt = d
			break
		}
	}
	if doubt == nil {
		return map[string]any{"ok": false, "error": "no such doubt"}
	}
	if st := str(doubt["status"]); st == "resolved" || st == "dropped" {
		return map[string]any{"ok": true, "skipped": true, "status": st}
	}
	payload, _ := json.Marshal(map[string]any{"doubt": doubt["text"], "source": doubt["source"],
		"context": doubtContext(rec, doubt)})
	model := ""
	if q, _ := s.Store.Settings()["quality"].(map[string]any); q != nil {
		model = str(q["model"])
	}
	raw, err := s.clientWith(model, 90).Complete(generate.DoubtResolverSystem(), string(payload))
	if err != nil {
		return map[string]any{"ok": false, "error": "核查失败"}
	}
	data, err := parseJSONObject(raw)
	if err != nil {
		return map[string]any{"ok": false, "error": "核查失败"}
	}
	verdict := strings.TrimSpace(str(data["verdict"]))
	if verdict != "resolved" && verdict != "accepted" && verdict != "needs_user" {
		verdict = "accepted"
	}
	answer := clipRunes(str(data["answer"]), 200)
	why := clipRunes(str(data["why"]), 300)
	changedPage := any(nil)
	spec, _ := rec["spec"].(map[string]any)
	steps := arrOf(spec["steps"])
	if verdict == "resolved" {
		if patch, ok := data["patch"].(string); ok && len([]rune(patch)) >= 60 {
			idx := -1
			if pg, ok := data["page"].(float64); ok {
				p := int(pg)
				if p >= 1 && p <= len(steps) {
					idx = p - 1
				}
			}
			if idx < 0 {
				if pg, ok := doubt["page"].(float64); ok {
					idx = int(pg)
				}
			}
			if idx >= 0 && idx < len(steps) {
				st, _ := steps[idx].(map[string]any)
				old := str(st["detail"])
				if strings.TrimSpace(patch) != strings.TrimSpace(old) {
					edits := arrOf(rec["edits"])
					edits = append(edits, map[string]any{"at": float64(time.Now().Unix()), "kind": "doubt",
						"page": idx + 1, "before": clipRunes(old, 400), "after": clipRunes(patch, 400), "doubtId": did})
					rec["edits"] = edits
					st["detail"] = patch
					st["editedBy"] = "auto"
					changedPage = idx + 1
				}
			}
		}
	}
	status := "investigating"
	if verdict == "resolved" {
		status = "resolved"
	} else if verdict == "accepted" {
		status = "accepted"
	}
	doubt["status"] = status
	if answer != "" {
		doubt["resolution"] = answer + "｜" + why
	} else {
		doubt["resolution"] = why
	}
	doubt["by"] = "auto"
	doubt["updatedAt"] = float64(time.Now().Unix())
	doubt["verdict"] = verdict
	if verdict == "needs_user" {
		doubt["suggestion"] = why
	}
	rec["doubts"] = doubts
	s.Store.SaveTopic(tid, rec)
	return map[string]any{"ok": true, "id": did, "verdict": verdict, "answer": answer, "why": why,
		"changedPage": changedPage}
}

func (s *Server) doubtAuto(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	tid := str(b["topicId"])
	limit := 2
	if v, ok := toF(b["limit"]); ok && v > 0 {
		limit = int(v)
	}
	if limit < 1 {
		limit = 1
	}
	if limit > 3 {
		limit = 3
	}
	type target struct{ tid, did string }
	targets := []target{}
	if tid != "" {
		rec, err := s.Store.ReadTopic(tid)
		if err != nil {
			writeJSON(w, 404, map[string]any{"error": "no such topic"})
			return
		}
		for _, rd := range arrOf(rec["doubts"]) {
			if d, ok := rd.(map[string]any); ok {
				st := str(d["status"])
				if (st == "open" || st == "investigating") && len(targets) < limit {
					targets = append(targets, target{tid, str(d["id"])})
				}
			}
		}
	} else {
		for _, d := range s.collectDoubts("open") {
			if len(targets) >= limit {
				break
			}
			targets = append(targets, target{str(d["topicId"]), str(d["id"])})
		}
	}
	results := []map[string]any{}
	resolved, accepted, fixed := 0, 0, 0
	for _, tg := range targets {
		res := s.resolveOne(tg.tid, tg.did)
		results = append(results, res)
		if str(res["verdict"]) == "resolved" {
			resolved++
		}
		if str(res["verdict"]) == "accepted" {
			accepted++
		}
		if res["changedPage"] != nil {
			fixed++
		}
	}
	writeJSON(w, 200, map[string]any{"ok": true, "checked": len(results), "resolved": resolved,
		"accepted": accepted, "fixed": fixed, "results": results})
}

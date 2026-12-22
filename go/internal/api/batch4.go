package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"vibe-learning/internal/generate"
	"vibe-learning/internal/store"
)

// 课程生成锁：键 courseId:nodeId，超过 5 分钟失效。
var courseGenLock = struct {
	sync.Mutex
	m map[string]float64
}{m: map[string]float64{}}

func courseLockCheck(key string) (bool, int) {
	courseGenLock.Lock()
	defer courseGenLock.Unlock()
	if t, ok := courseGenLock.m[key]; ok && time.Since(time.Unix(int64(t), 0)).Seconds() < 300 {
		return true, int(300 - time.Since(time.Unix(int64(t), 0)).Seconds())
	}
	courseGenLock.m[key] = float64(time.Now().Unix())
	return false, 0
}

func courseLockDrop(key string) {
	courseGenLock.Lock()
	delete(courseGenLock.m, key)
	courseGenLock.Unlock()
}

// ---------- G1 建课 ----------

var idClean = regexp.MustCompile(`[^0-9a-zA-Z_-]`)

func ranksFromDeps(nodes []map[string]any) map[string]int {
	ids := []string{}
	deps := map[string][]string{}
	for _, n := range nodes {
		id := str(n["id"])
		ids = append(ids, id)
		for _, d := range arrOf(n["deps"]) {
			deps[id] = append(deps[id], str(d))
		}
	}
	rank := map[string]int{}
	for _, id := range ids {
		rank[id] = 0
	}
	for k := 0; k < len(ids)+2; k++ {
		changed := false
		for _, id := range ids {
			for _, d := range deps[id] {
				if r, ok := rank[d]; ok && rank[id] < r+1 {
					rank[id] = r + 1
					changed = true
				}
			}
		}
		if !changed {
			break
		}
	}
	return rank
}

func (s *Server) makeCourse(title, goal string) (map[string]any, error) {
	prompt := "领域：" + title
	if goal != "" {
		prompt += "\n学习目标：" + goal
	}
	prompt += "\n请给出概念依赖图。"
	cl := s.client()
	raw, err := cl.Complete(generate.CourseSystem(), prompt)
	if err != nil {
		return nil, err
	}
	data, perr := parseJSONObject(raw)
	if perr != nil {
		raw2, err2 := cl.Complete(generate.CourseSystem(), prompt+"\n（上次输出不是合法 JSON，请只输出 JSON。）")
		if err2 != nil {
			return nil, err2
		}
		data, perr = parseJSONObject(raw2)
		if perr != nil {
			return nil, perr
		}
	}
	rawNodes := arrOf(data["nodes"])
	allIDs := map[string]bool{}
	for _, rn := range rawNodes {
		if n, ok := rn.(map[string]any); ok {
			allIDs[str(n["id"])] = true
		}
	}
	seen := map[string]bool{}
	nodes := []map[string]any{}
	for i, rn := range rawNodes {
		if i >= 16 {
			break
		}
		n, ok := rn.(map[string]any)
		if !ok {
			continue
		}
		nid := clipRunes(idClean.ReplaceAllString(str(n["id"]), ""), 12)
		if nid == "" {
			nid = fmt.Sprintf("n%d", i+1)
		}
		for seen[nid] {
			nid += "_2"
		}
		seen[nid] = true
		label := clipRunes(strings.TrimSpace(str(n["label"])), 24)
		if label == "" {
			label = nid
		}
		deps := []any{}
		for _, d := range arrOf(n["deps"]) {
			ds := str(d)
			if allIDs[ds] {
				deps = append(deps, ds)
			}
		}
		nodes = append(nodes, map[string]any{"id": nid, "label": label,
			"plain": clipRunes(strings.TrimSpace(str(n["plain"])), 40), "deps": deps, "topicId": nil})
	}
	if len(nodes) < 4 {
		return nil, fmt.Errorf("概念少于 4 个，模型输出不可用")
	}
	ids := map[string]bool{}
	for _, n := range nodes {
		ids[str(n["id"])] = true
	}
	for _, n := range nodes {
		out := []any{}
		for _, d := range arrOf(n["deps"]) {
			if ids[str(d)] && str(d) != str(n["id"]) {
				out = append(out, d)
			}
		}
		n["deps"] = out
	}
	rank := ranksFromDeps(nodes)
	for _, n := range nodes {
		r := rank[str(n["id"])]
		if r > 6 {
			r = 6
		}
		n["rank"] = r
	}
	edges := []any{}
	for _, n := range nodes {
		for _, d := range arrOf(n["deps"]) {
			edges = append(edges, map[string]any{"from": d, "to": n["id"], "label": ""})
		}
	}
	cid := time.Now().Format("20060102-150405") + "-" + randHex(4)
	t := str(data["title"])
	if t == "" {
		t = title
	}
	sm := str(data["summary"])
	if sm == "" {
		sm = goal
	}
	// nodes 存成 []any 便于统一读写
	na := make([]any, len(nodes))
	for i, n := range nodes {
		na[i] = n
	}
	course := map[string]any{"id": cid, "title": clipRunes(t, 40), "summary": clipRunes(sm, 120),
		"goal": goal, "createdAt": float64(time.Now().Unix()), "nodes": na, "edges": edges}
	if err := store.SaveJSONAtomic(s.coursePath(cid), course); err != nil {
		return nil, err
	}
	return course, nil
}

func (s *Server) coursePath(cid string) string {
	return s.dir("courses") + string(separator()) + cid + ".json"
}

func (s *Server) courseCreate(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	title := clipRunes(strings.TrimSpace(str(b["title"])), 60)
	if title == "" {
		writeJSON(w, 400, map[string]any{"error": "need title"})
		return
	}
	goal := clipRunes(strings.TrimSpace(str(b["goal"])), 120)
	course, err := s.makeCourse(title, goal)
	if err != nil {
		msg := "生成失败，再试一次"
		if strings.Contains(err.Error(), "少于 4 个") {
			msg = "生成失败，再试一次"
		}
		writeJSON(w, 200, map[string]any{"ok": false, "message": msg})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "course": s.Store.CourseView(course)})
}

// ---------- G2 学一个节点 ----------

func (s *Server) courseLearn(w http.ResponseWriter, r *http.Request) {
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	cid := str(b["courseId"])
	c, err := s.Store.ReadCourse(cid)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such course"})
		return
	}
	nid := str(b["nodeId"])
	var node map[string]any
	nodes := arrOf(c["nodes"])
	for _, rn := range nodes {
		if n, ok := rn.(map[string]any); ok && str(n["id"]) == nid {
			node = n
			break
		}
	}
	if node == nil {
		writeJSON(w, 404, map[string]any{"error": "no such node"})
		return
	}
	if tid := str(node["topicId"]); tid != "" {
		if rec, err := s.Store.ReadTopic(tid); err == nil {
			writeJSON(w, 200, map[string]any{"ok": true, "topicId": tid, "created": false, "spec": rec["spec"]})
			return
		}
	}
	lockKey := cid + ":" + nid
	if busy, wait := courseLockCheck(lockKey); busy {
		writeJSON(w, 409, map[string]any{"error": "busy", "message": "这个节点正在生成，等它完成", "waitSec": wait})
		return
	}
	pre, post := []string{}, []string{}
	for _, rn := range nodes {
		n, _ := rn.(map[string]any)
		if n == nil {
			continue
		}
		for _, d := range arrOf(node["deps"]) {
			if str(d) == str(n["id"]) {
				pre = append(pre, str(n["label"]))
			}
		}
		for _, d := range arrOf(n["deps"]) {
			if str(d) == nid {
				post = append(post, str(n["label"]))
			}
		}
	}
	q := fmt.Sprintf("在《%s》这个体系里学「%s」这个环节。", str(c["title"]), str(node["label"]))
	if pl := str(node["plain"]); pl != "" {
		q += "它的意思是：" + pl + "。"
	}
	if len(pre) > 0 {
		if len(pre) > 3 {
			pre = pre[:3]
		}
		q += "前置概念已经学了：" + strings.Join(pre, "、") + "。"
	}
	if len(post) > 0 {
		if len(post) > 3 {
			post = post[:3]
		}
		q += "它为后面的" + strings.Join(post, "、") + "打基础。"
	}
	q += "请讲清它解决什么问题、依赖前置的什么、怎么用。"
	q300 := clipRunes(q, 300)

	// 占位卡：先落一篇 generating 的话题与概念卡，前端显示为正在生成
	now := float64(time.Now().Unix())
	stubSpec := map[string]any{"title": node["label"], "summary": str(node["plain"]), "tags": []any{c["title"]},
		"nodes": []any{}, "edges": []any{}, "steps": []any{}, "generating": true}
	if str(stubSpec["summary"]) == "" {
		stubSpec["summary"] = "正在生成…"
	}
	stubTID := store.NewTopicID()
	rec0 := s.newTopicRecord(stubTID, stubSpec, q300, now)
	rec0["generating"] = true
	rec0["course"] = map[string]any{"id": c["id"], "node": nid, "title": c["title"]}
	_ = s.Store.SaveTopic(stubTID, rec0)
	node["topicId"] = stubTID
	_ = store.SaveJSONAtomic(s.coursePath(cid), c)
	stubCID := "c" + strings.ReplaceAll(stubTID, "-", "")
	card := s.conceptCard(stubCID, stubTID, stubSpec, q300, now)
	card["systems"] = []any{c["id"]}
	card["generating"] = true
	_ = s.Store.SaveConcept(stubCID, card)

	dropStub := func() {
		_ = removeIfExists(s.dir("concepts") + string(separator()) + stubCID + ".json")
		_ = removeIfExists(s.dir("topics") + string(separator()) + stubTID + ".json")
		node["topicId"] = nil
		_ = store.SaveJSONAtomic(s.coursePath(cid), c)
	}

	cl := s.client()
	res, err := generate.Run(cl, q300, nil)
	if err != nil {
		courseLockDrop(lockKey)
		dropStub()
		writeJSON(w, 200, map[string]any{"error": "upstream_unavailable", "message": "模型没给出可用结果，重试一次"})
		return
	}
	spec := res.Spec
	rec, err := s.Store.ReadTopic(stubTID)
	if err != nil {
		rec = rec0
	}
	rec["spec"] = spec
	rec["generating"] = false
	rec["updatedAt"] = float64(time.Now().Unix())
	rec["course"] = map[string]any{"id": c["id"], "node": nid, "title": c["title"]}
	_ = s.Store.SaveTopic(stubTID, rec)
	_ = removeIfExists(s.dir("concepts") + string(separator()) + stubCID + ".json")

	tid := stubTID
	for i, ru := range arrOf(spec["unsure"]) {
		if i >= 3 {
			break
		}
		text := ""
		if m, ok := ru.(map[string]any); ok {
			text = str(m["text"])
		} else {
			text = str(ru)
		}
		if text != "" {
			s.addDoubt(tid, text, "model", nil)
		}
	}
	node["topicId"] = tid
	_ = store.SaveJSONAtomic(s.coursePath(cid), c)
	finalID := "c" + strings.ReplaceAll(tid, "-", "")
	fc := s.conceptCard(finalID, tid, spec, q300, now)
	fc["systems"] = []any{c["id"]}
	_ = s.Store.SaveConcept(finalID, fc)
	courseLockDrop(lockKey)
	if rec, err := s.Store.ReadTopic(tid); err == nil {
		rec["course"] = map[string]any{"id": c["id"], "node": nid, "title": c["title"]}
		_ = s.Store.SaveTopic(tid, rec)
	}
	go func() { s.qualityJob(tid, q300) }()
	writeJSON(w, 200, map[string]any{"ok": true, "topicId": tid, "created": true, "spec": spec,
		"warnings": res.Warnings, "attempts": res.Attempts})
}

// ---------- 小工具 ----------

func (s *Server) newTopicRecord(id string, spec map[string]any, q string, now float64) map[string]any {
	tags, _ := spec["tags"].([]any)
	if tags == nil {
		tags = []any{}
	}
	addedNodes := []any{}
	for _, rn := range arrOf(spec["nodes"]) {
		if n, ok := rn.(map[string]any); ok {
			addedNodes = append(addedNodes, n["id"])
		}
	}
	steps := arrOf(spec["steps"])
	addedSteps := make([]any, len(steps))
	for i := range steps {
		addedSteps[i] = i
	}
	return map[string]any{"v": 2, "id": id, "question": q, "createdAt": now, "updatedAt": now,
		"tags": tags, "spec": spec,
		"turns": []any{map[string]any{"id": "t1", "q": q, "at": now, "kind": "initial",
			"addedNodes": addedNodes, "addedSteps": addedSteps}},
		"edits": []any{}, "reviews": []any{}, "intervalDays": 0, "nextReviewAt": now + 86400, "myNote": ""}
}

func (s *Server) conceptCard(cid, tid string, spec map[string]any, q string, now float64) map[string]any {
	title := str(spec["title"])
	rec := map[string]any{"spec": spec, "reviews": []any{}, "nextReviewAt": now, "intervalDays": 0}
	return map[string]any{"id": cid, "name": clipRunes(title, 40), "aliases": []any{clipRunes(q, 60)},
		"oneLine": clipRunes(str(spec["summary"]), 80), "topicId": tid,
		"systems": []any{}, "links": []any{}, "sources": []any{},
		"status":    store.ConceptStatus(rec),
		"origin":    map[string]any{"question": q, "at": now},
		"createdAt": now}
}

func (s *Server) addDoubt(tid, text, source string, page any) map[string]any {
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		return nil
	}
	ds := arrOf(rec["doubts"])
	txt := clipRunes(strings.TrimSpace(text), 200)
	if txt == "" {
		return nil
	}
	for _, rd := range ds {
		if d, ok := rd.(map[string]any); ok && str(d["text"]) == txt {
			st := str(d["status"])
			if st == "open" || st == "investigating" {
				return nil
			}
		}
	}
	src := "user"
	switch source {
	case "model", "critic", "quiz", "user", "organize", "rebuild", "lecture":
		src = source
	}
	by := "auto"
	if src == "user" {
		by = "user"
	}
	d := map[string]any{"id": "d" + randHex(8), "text": txt, "source": src, "page": page, "term": "",
		"status": "open", "at": float64(time.Now().Unix()), "resolution": "", "by": by}
	ds = append(ds, d)
	rec["doubts"] = ds
	_ = s.Store.SaveTopic(tid, rec)
	return d
}

// ---------- Q6 周报 ----------

func (s *Server) report(w http.ResponseWriter, r *http.Request) {
	now := float64(time.Now().Unix())
	weekAgo := now - 7*86400
	items, _ := s.Store.ListTopics()
	recs := []map[string]any{}
	for _, it := range items {
		if rec, err := s.Store.ReadTopic(it.ID); err == nil {
			recs = append(recs, rec)
		}
	}
	newN := 0
	for _, rec := range recs {
		if numOf(rec["createdAt"]) >= weekAgo {
			newN++
		}
	}
	revs := []map[string]any{}
	for _, rec := range recs {
		for _, rr := range arrOf(rec["reviews"]) {
			if rm, ok := rr.(map[string]any); ok && numOf(rm["at"]) >= weekAgo {
				revs = append(revs, rm)
			}
		}
	}
	avg := 0.0
	if len(revs) > 0 {
		sum := 0.0
		for _, rv := range revs {
			sum += numOf(rv["finalScore"])
		}
		avg = float64(int(sum/float64(len(revs))*100+0.5)) / 100
	}
	due := []map[string]any{}
	for _, rec := range recs {
		if numOf(rec["nextReviewAt"]) <= now && numOf(rec["nextReviewAt"]) > 0 {
			due = append(due, rec)
		}
	}
	doubts := s.collectDoubts("")
	openD := []map[string]any{}
	for _, d := range doubts {
		st := str(d["status"])
		if st == "open" || st == "investigating" {
			openD = append(openD, d)
		}
	}
	weak := []string{}
	for _, rec := range recs {
		rs := arrOf(rec["reviews"])
		if len(rs) > 0 {
			if last, ok := rs[len(rs)-1].(map[string]any); ok && numOf(last["finalScore"]) <= 1 {
				sp, _ := rec["spec"].(map[string]any)
				t := str(sp["title"])
				if t == "" {
					t = str(rec["question"])
				}
				weak = append(weak, t)
			}
		}
	}
	L := []string{"# 周报 · " + ts(now).Format("2006-01-02"), "", "统计窗口：最近 7 天", "",
		"## 这周做了什么", "",
		fmt.Sprintf("- 新学 %d 篇，累计 %d 篇", newN, len(recs))}
	revLine := fmt.Sprintf("- 答题 %d 次", len(revs))
	if len(revs) > 0 {
		revLine += fmt.Sprintf("，平均 %.1f 分", avg)
	}
	L = append(L, revLine, fmt.Sprintf("- 产生疑点 %d 条，已解决 %d 条", len(doubts), len(doubts)-len(openD)), "")
	L = append(L, "## 还欠着的", "")
	L = append(L, fmt.Sprintf("- 到期没复习：%d 篇", len(due)))
	for i, rec := range due {
		if i >= 5 {
			break
		}
		sp, _ := rec["spec"].(map[string]any)
		t := str(sp["title"])
		if t == "" {
			t = str(rec["question"])
		}
		L = append(L, "  - 《"+t+"》")
	}
	L = append(L, fmt.Sprintf("- 未决疑点：%d 条", len(openD)))
	srcMap := map[string]string{"model": "模型自述", "critic": "核查", "quiz": "自测", "user": "你", "organize": "整理"}
	for i, d := range openD {
		if i >= 5 {
			break
		}
		src := str(d["source"])
		if v, ok := srcMap[src]; ok {
			src = v
		}
		L = append(L, fmt.Sprintf("  - %s（来自%s）", clipRunes(str(d["text"]), 40), src))
	}
	L = append(L, "")
	if len(weak) > 0 {
		L = append(L, "## 该回头补的", "")
		for i, w := range weak {
			if i >= 5 {
				break
			}
			L = append(L, "- 《"+w+"》")
		}
		L = append(L, "")
	}
	L = append(L, "## 一句话", "")
	if len(openD) > 0 && len(due) > 0 {
		L = append(L, fmt.Sprintf("先处理 %d 条疑点、把 %d 篇到期的复习掉，再学新的。", len(openD), len(due)))
	} else if len(due) > 0 {
		L = append(L, fmt.Sprintf("这周先把 %d 篇到期的复习完，比学新的更值。", len(due)))
	} else if len(openD) > 0 {
		L = append(L, fmt.Sprintf("没有到期的，但有 %d 条疑点悬着，挑一条查清楚。", len(openD)))
	} else {
		L = append(L, "没有欠账。可以开一个新体系，或者把某篇从头复述一遍自测。")
	}
	md := strings.Join(L, "\n") + "\n"
	outdir := s.dir("reports")
	_ = mkdirAll(outdir)
	fp := outdir + string(separator()) + ts(now).Format("week-2006-01-02") + ".md"
	_ = writeFile(fp, md)
	writeJSON(w, 200, map[string]any{"ok": true, "markdown": md, "file": fp})
}

// ---------- Q7 复检 ----------

var blocking = map[string]bool{"fact": true, "logic": true, "offtopic": true}

func (s *Server) setQuality(tid string, fields map[string]any) {
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		return
	}
	q, _ := rec["quality"].(map[string]any)
	if q == nil {
		q = map[string]any{}
	}
	for k, v := range fields {
		q[k] = v
	}
	q["at"] = float64(time.Now().Unix())
	rec["quality"] = q
	_ = s.Store.SaveTopic(tid, rec)
}

func (s *Server) criticReview(spec map[string]any, question, model string, sources []*sourceRec) map[string]any {
	steps := arrOf(spec["steps"])
	pages := []any{}
	anchors := []any{}
	for i, rs := range steps {
		st, _ := rs.(map[string]any)
		pages = append(pages, map[string]any{"page": i + 1, "caption": st["caption"],
			"detail": st["detail"], "points": st["points"]})
		if a, ok := st["anchor"].(map[string]any); ok {
			anchors = append(anchors, map[string]any{"page": i + 1, "sourceId": a["sourceId"], "quote": a["quote"], "verified": a["verified"]})
		}
	}
	payload := map[string]any{"question": question, "summary": spec["summary"], "pages": pages, "quiz": spec["quiz"]}
	checkAnchors := len(sources) > 0 && len(anchors) > 0
	if checkAnchors {
		srcs := []any{}
		for _, sc := range sources {
			srcs = append(srcs, map[string]any{"id": sc.ID, "title": sc.Title, "text": clipRunes(sc.Text, 4000)})
		}
		payload["sources"] = srcs
		payload["anchors"] = anchors
	}
	js, _ := json.Marshal(payload)
	prompt := "待审内容如下（JSON）：\n" + string(js)
	if checkAnchors {
		prompt += "\n\n除了原有检查，请逐页判断 anchors 里的引用是否真的支持该页的论述。在输出 JSON 里增加：\"anchorChecks\": [{\"page\":1,\"verdict\":\"support|weak|unsupported\",\"note\":\"一句话说清\"}]（每一页 anchor 一条，按 page 对齐）。只输出一个 JSON。"
	}
	raw, err := s.clientWith(model, 90).Complete(generate.CriticSystem(), prompt)
	if err != nil {
		return nil
	}
	data, err := parseJSONObject(raw)
	if err != nil {
		return nil
	}
	issues, verdict, scores := normIssues(data, len(steps))
	out := map[string]any{"issues": issues, "verdict": verdict, "scores": scores, "model": model, "rubric": "v1"}
	if checkAnchors {
		out["anchorChecks"] = normAnchorChecks(data["anchorChecks"], len(steps))
	}
	return out
}

// normAnchorChecks：引用与论述相关性（critic 第二轮检查）的结果归一。
func normAnchorChecks(raw any, pageCount int) []any {
	out := []any{}
	for _, rc := range arrOf(raw) {
		m, ok := rc.(map[string]any)
		if !ok {
			continue
		}
		pg := intOf(m["page"])
		if pg < 1 || pg > pageCount {
			continue
		}
		v := strings.ToLower(strings.TrimSpace(str(m["verdict"])))
		switch v {
		case "support", "weak", "unsupported":
		default:
			continue
		}
		out = append(out, map[string]any{"page": pg, "verdict": v, "note": clipRunes(strings.TrimSpace(str(m["note"])), 80)})
		if len(out) >= 12 {
			break
		}
	}
	return out
}

func normIssues(data map[string]any, pageCount int) ([]any, string, map[string]any) {
	out := []any{}
	for i, ri := range arrOf(data["issues"]) {
		if i >= 5 {
			break
		}
		it, ok := ri.(map[string]any)
		if !ok {
			continue
		}
		lvl := strings.ToLower(strings.TrimSpace(str(it["level"])))
		switch lvl {
		case "fact", "logic", "vague", "offtopic":
		default:
			lvl = "vague"
		}
		page := intOf(it["page"])
		hi := pageCount
		if hi == 0 {
			hi = 1
		}
		if page < 1 {
			page = 1
		}
		if page > hi {
			page = hi
		}
		quote := clipRunes(strings.TrimSpace(str(it["quote"])), 40)
		problem := clipRunes(strings.TrimSpace(str(it["problem"])), 80)
		if problem == "" || quote == "" {
			continue
		}
		out = append(out, map[string]any{"page": page, "level": lvl, "quote": quote, "problem": problem,
			"fix": clipRunes(strings.TrimSpace(str(it["fix"])), 80)})
	}
	sc, _ := data["scores"].(map[string]any)
	num := func(k string) any {
		f, ok := toF(sc[k])
		if !ok {
			return nil
		}
		n := int(f + 0.5)
		if n < 1 {
			n = 1
		}
		if n > 5 {
			n = 5
		}
		return n
	}
	scores := map[string]any{"accuracy": num("accuracy"), "depth": num("depth"), "clarity": num("clarity")}
	verdict := "pass"
	for _, ri := range out {
		if m, ok := ri.(map[string]any); ok && blocking[str(m["level"])] {
			verdict = "revise"
		}
	}
	return out, verdict, scores
}

func (s *Server) reviseDetails(spec map[string]any, issues []any, question string) []map[string]any {
	pageSet := map[int]bool{}
	blk := []any{}
	for _, ri := range issues {
		if m, ok := ri.(map[string]any); ok && blocking[str(m["level"])] {
			blk = append(blk, m)
			pageSet[intOf(m["page"])] = true
		}
	}
	if len(blk) == 0 {
		return nil
	}
	pages := []int{}
	for p := range pageSet {
		pages = append(pages, p)
	}
	sort.Ints(pages)
	steps := arrOf(spec["steps"])
	pl := []any{}
	for _, pg := range pages {
		if pg < 1 || pg > len(steps) {
			continue
		}
		st, _ := steps[pg-1].(map[string]any)
		pl = append(pl, map[string]any{"page": pg, "caption": st["caption"], "detail": st["detail"], "points": st["points"]})
	}
	payload := map[string]any{"question": question, "pages": pl, "issues": blk}
	js, _ := json.Marshal(payload)
	raw, err := s.client().Complete(generate.ReviseSystem(), "原文与审查意见如下（JSON）：\n"+string(js))
	if err != nil {
		return nil
	}
	data, err := parseJSONObject(raw)
	if err != nil {
		return nil
	}
	out := []map[string]any{}
	for _, rp := range arrOf(data["pages"]) {
		it, ok := rp.(map[string]any)
		if !ok {
			continue
		}
		pg := intOf(it["page"])
		detail := strings.TrimSpace(str(it["detail"]))
		if detail == "" || pg < 1 || pg > len(steps) {
			continue
		}
		pts := []any{}
		for _, x := range arrOf(it["points"]) {
			if s2 := strings.TrimSpace(str(x)); s2 != "" && len(pts) < 5 {
				pts = append(pts, clipRunes(s2, 40))
			}
		}
		out = append(out, map[string]any{"page": pg, "detail": clipRunes(detail, 900), "points": pts})
	}
	return out
}

func (s *Server) qualityJob(tid, question string) {
	defer func() {
		if r := recover(); r != nil {
			s.setQuality(tid, map[string]any{"status": "failed", "error": clipRunes(fmt.Sprint(r), 200)})
		}
	}()
	rec, err := s.Store.ReadTopic(tid)
	if err != nil {
		return
	}
	spec, _ := rec["spec"].(map[string]any)
	st := s.Store.Settings()
	qcfg, _ := st["quality"].(map[string]any)
	if qcfg == nil {
		qcfg = map[string]any{}
	}
	srcIDs := stringList(rec["sourceIds"], 3, 24)
	srcs := []*sourceRec{}
	for _, id := range srcIDs {
		if sc, err := s.loadSource(id); err == nil {
			srcs = append(srcs, sc)
		}
	}
	res := s.criticReview(spec, question, str(qcfg["model"]), srcs)
	if res == nil {
		s.setQuality(tid, map[string]any{"status": "failed", "error": "critic unavailable"})
		return
	}
	issues := arrOf(res["issues"])
	blockList := []any{}
	for _, ri := range issues {
		if m, ok := ri.(map[string]any); ok && blocking[str(m["level"])] {
			blockList = append(blockList, m)
		}
	}
	revised := false
	if len(blockList) > 0 {
		if b, _ := qcfg["autoRevise"].(bool); b {
			if fixes := s.reviseDetails(spec, issues, question); len(fixes) > 0 {
				if rec2, err := s.Store.ReadTopic(tid); err == nil {
					sp2, _ := rec2["spec"].(map[string]any)
					steps := arrOf(sp2["steps"])
					for _, f := range fixes {
						pg := intOf(f["page"])
						if pg >= 1 && pg <= len(steps) {
							st2, _ := steps[pg-1].(map[string]any)
							st2["detail"] = f["detail"]
							if pts := arrOf(f["points"]); len(pts) > 0 {
								st2["points"] = pts
							}
						}
					}
					_ = s.Store.SaveTopic(tid, rec2)
					revised = true
				}
			}
		}
	}
	// 引用与论述的相关性（critic 第二轮检查）：写回 anchor.relevance；unsupported 记疑点
	if checks := arrOf(res["anchorChecks"]); len(checks) > 0 {
		if recA, err := s.Store.ReadTopic(tid); err == nil {
			spA, _ := recA["spec"].(map[string]any)
			stepsA := arrOf(spA["steps"])
			type pendingDoubt struct {
				pg   int
				note string
			}
			pending := []pendingDoubt{}
			for _, ci := range checks {
				cm, ok := ci.(map[string]any)
				if !ok {
					continue
				}
				pg := intOf(cm["page"])
				v := str(cm["verdict"])
				note := strings.TrimSpace(str(cm["note"]))
				if pg < 1 || pg > len(stepsA) {
					continue
				}
				stA, ok := stepsA[pg-1].(map[string]any)
				if !ok {
					continue
				}
				a, ok := stA["anchor"].(map[string]any)
				if !ok {
					continue
				}
				a["relevance"] = v
				if note != "" {
					a["relevanceNote"] = note
				}
				if v == "unsupported" {
					pending = append(pending, pendingDoubt{pg: pg, note: note})
				}
			}
			_ = s.Store.SaveTopic(tid, recA)
			for _, d := range pending {
				s.addDoubt(tid, "引用不支持本页论述："+clipRunes(d.note, 100), "critic", d.pg)
			}
		}
	}
	for _, ri := range issues {
		if m, ok := ri.(map[string]any); ok {
			lvl := str(m["level"])
			if lvl == "fact" || lvl == "vague" {
				txt := str(m["detail"])
				if txt == "" {
					txt = str(m["quote"])
				}
				s.addDoubt(tid, lvl+"："+clipRunes(txt, 120), "critic", m["page"])
			}
		}
	}
	status := "pass"
	if len(blockList) > 0 {
		status = "revise"
	}
	s.setQuality(tid, map[string]any{"status": status, "verdict": res["verdict"], "issues": issues,
		"scores": res["scores"], "criticModel": res["model"], "rubric": res["rubric"], "revised": revised,
		"anchorChecks": res["anchorChecks"]})
}

func (s *Server) sweepCandidates(limit int) []string {
	now := float64(time.Now().Unix())
	items, _ := s.Store.ListTopics()
	type cand struct {
		pri int
		ts  float64
		id  string
	}
	cs := []cand{}
	for _, it := range items {
		rec, err := s.Store.ReadTopic(it.ID)
		if err != nil {
			continue
		}
		spec, _ := rec["spec"].(map[string]any)
		hasDetail := false
		for _, rs := range arrOf(spec["steps"]) {
			if st, ok := rs.(map[string]any); ok && str(st["detail"]) != "" {
				hasDetail = true
				break
			}
		}
		if !hasDetail {
			continue
		}
		q, _ := rec["quality"].(map[string]any)
		edited := numOf(rec["updatedAt"])
		if edited == 0 {
			edited = numOf(rec["createdAt"])
		}
		checked := 0.0
		if q != nil {
			checked = numOf(q["at"])
		}
		if len(q) > 0 && now-checked < 12*3600 {
			continue
		}
		pri := 0
		if now-edited < 86400 {
			pri = 0
		} else if len(q) == 0 {
			pri = 1
		} else if now-checked > 7*86400 {
			pri = 2
		} else {
			continue
		}
		cs = append(cs, cand{pri, -edited, it.ID})
	}
	sort.SliceStable(cs, func(i, j int) bool {
		if cs[i].pri != cs[j].pri {
			return cs[i].pri < cs[j].pri
		}
		if cs[i].ts != cs[j].ts {
			return cs[i].ts < cs[j].ts
		}
		return cs[i].id < cs[j].id
	})
	out := []string{}
	for i, c := range cs {
		if i >= limit {
			break
		}
		out = append(out, c.id)
	}
	return out
}

func (s *Server) sweep(w http.ResponseWriter, r *http.Request) {
	// GET：给守护进程看「上次什么时候查的、现在有哪些候选」
	if r.Method == http.MethodGet {
		histPath := s.dir("sweep.json")
		var hist []any
		last := 0.0
		if b, err := readFileBytes(histPath); err == nil {
			if json.Unmarshal(b, &hist) == nil && len(hist) > 0 {
				if m, ok := hist[len(hist)-1].(map[string]any); ok {
					last = numOf(m["at"])
				}
			}
		}
		if hist == nil {
			hist = []any{}
		}
		tail := hist
		if len(tail) > 5 {
			tail = tail[len(tail)-5:]
		}
		writeJSON(w, 200, map[string]any{"last": last, "candidates": s.sweepCandidates(10), "history": tail})
		return
	}
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	st := s.Store.Settings()
	if q, _ := st["quality"].(map[string]any); q != nil && str(q["mode"]) == "off" {
		writeJSON(w, 200, map[string]any{"skipped": "quality off"})
		return
	}
	limit := 10
	if v, ok := toF(b["limit"]); ok && v > 0 {
		limit = int(v)
	}
	if limit < 1 {
		limit = 1
	}
	if limit > 30 {
		limit = 30
	}
	tids := s.sweepCandidates(limit)
	rep := map[string]any{"at": float64(time.Now().Unix()), "source": "manual", "checked": 0, "fixed": 0, "issues": 0, "items": []any{}}
	items := []any{}
	for _, tid := range tids {
		before, err := s.Store.ReadTopic(tid)
		if err != nil {
			continue
		}
		s.qualityJob(tid, str(before["question"]))
		after, err := s.Store.ReadTopic(tid)
		if err != nil {
			continue
		}
		q, _ := after["quality"].(map[string]any)
		n := len(arrOf(q["issues"]))
		rep["checked"] = intOf(rep["checked"]) + 1
		rep["issues"] = intOf(rep["issues"]) + n
		revised, _ := q["revised"].(bool)
		if revised {
			rep["fixed"] = intOf(rep["fixed"]) + 1
		}
		sp, _ := after["spec"].(map[string]any)
		items = append(items, map[string]any{"id": tid, "title": sp["title"], "status": q["status"],
			"issues": n, "revised": revised})
		rec, _ := s.Store.ReadTopic(tid)
		if qq, ok := rec["quality"].(map[string]any); ok {
			qq["dailyCheck"] = map[string]any{"at": float64(time.Now().Unix()), "status": q["status"],
				"issues": n, "fixed": revised, "source": "manual"}
			rec["quality"] = qq
			_ = s.Store.SaveTopic(tid, rec)
		}
	}
	rep["items"] = items
	histPath := s.dir("sweep.json")
	var hist []any
	if b, err := readFileBytes(histPath); err == nil {
		_ = json.Unmarshal(b, &hist)
	}
	hist = append(hist, rep)
	if len(hist) > 30 {
		hist = hist[len(hist)-30:]
	}
	_ = store.SaveJSONAtomic(histPath, hist)
	writeJSON(w, 200, rep)
}

// ---------- Q9 批量补标签 ----------

func (s *Server) backfillTags(w http.ResponseWriter, r *http.Request) {
	todo := []any{}
	items, _ := s.Store.ListTopics()
	for _, it := range items {
		rec, err := s.Store.ReadTopic(it.ID)
		if err != nil {
			continue
		}
		spec, _ := rec["spec"].(map[string]any)
		if len(arrOf(rec["tags"])) > 0 || len(arrOf(spec["tags"])) > 0 {
			continue
		}
		terms := []any{}
		for _, rn := range arrOf(spec["nodes"]) {
			if n, ok := rn.(map[string]any); ok && len(terms) < 5 {
				terms = append(terms, n["label"])
			}
		}
		todo = append(todo, map[string]any{"id": rec["id"], "title": spec["title"], "summary": spec["summary"], "terms": terms})
	}
	if len(todo) == 0 {
		writeJSON(w, 200, map[string]any{"ok": true, "updated": 0, "message": "都有标签了"})
		return
	}
	js, _ := json.Marshal(todo)
	prompt := "给下面每个话题打 2-4 个标签：第一个是学科（物理/计算机/生物/数学/历史/生活常识…），" +
		"后面是主题词（不超过 6 字）。只输出 JSON：{\"items\":[{\"id\":\"原样照抄\",\"tags\":[\"学科\",\"主题\"]}]}\n" + string(js)
	st := s.Store.Settings()
	model := ""
	if g, _ := st["grading"].(map[string]any); g != nil {
		model = str(g["model"])
	}
	raw, err := s.clientWith(model, 90).Complete(generate.System(nil), prompt)
	if err != nil {
		writeJSON(w, 200, map[string]any{"ok": false, "message": "打标失败，稍后再试"})
		return
	}
	data, err := parseJSONObject(raw)
	if err != nil {
		writeJSON(w, 200, map[string]any{"ok": false, "message": "打标失败，稍后再试"})
		return
	}
	n := 0
	for _, ri := range arrOf(data["items"]) {
		it, ok := ri.(map[string]any)
		if !ok {
			continue
		}
		tid := str(it["id"])
		tags := []any{}
		for _, x := range arrOf(it["tags"]) {
			if len(tags) >= 4 {
				break
			}
			tags = append(tags, clipRunes(strings.TrimSpace(str(x)), 12))
		}
		if tid == "" || len(tags) == 0 {
			continue
		}
		rec, err := s.Store.ReadTopic(tid)
		if err != nil {
			continue
		}
		rec["tags"] = tags
		if sp, ok := rec["spec"].(map[string]any); ok {
			sp["tags"] = tags
		}
		_ = s.Store.SaveTopic(tid, rec)
		n++
	}
	writeJSON(w, 200, map[string]any{"ok": true, "updated": n, "total": len(todo)})
}

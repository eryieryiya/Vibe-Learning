package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"vibe-learning/internal/generate"
	"vibe-learning/internal/llm"
	"vibe-learning/internal/store"
)

// ask 是生成入口：POST /api/ask {question} → 生成 → 落盘话题与概念卡 → 返回 {id, conceptId, spec}。
// 语义与 Python 的 /api/ask（非流式 JSON 分支）一致；Go 侧暂不支持追问（follow）。
func (s *Server) ask(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, 405, map[string]any{"error": "POST only"})
		return
	}
	var body map[string]any
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, 400, map[string]any{"error": "bad json"})
		return
	}
	rawQ := strings.TrimSpace(str(body["question"]))
	if rawQ == "" {
		rawQ = strings.TrimSpace(str(body["q"]))
	}
	q, intent := splitIntent(rawQ)
	mode := strings.ToLower(strings.TrimSpace(str(body["mode"])))
	if mode == "" {
		mode = intent
	}
	if mode != "new" && mode != "follow" {
		mode = ""
	}
	if q == "" {
		writeJSON(w, 400, map[string]any{"error": "empty question"})
		return
	}
	if len([]rune(q)) > 300 {
		writeJSON(w, 400, map[string]any{"error": "question too long"})
		return
	}
	releaseQuota, quotaOK := s.reserveQuota(w, r)
	if !quotaOK {
		return
	}
	quotaCommitted := false
	defer func() { releaseQuota(quotaCommitted) }()
	t0 := time.Now()
	// 追问：带 topicId（且 mode 不为 new）就留在这张图里；否则走新建
	topicID := ""
	if mode != "new" {
		topicID = strings.TrimSpace(str(body["topicId"]))
	}
	if topicID != "" {
		res, errMsg := s.askFollowup(topicID, q, mode == "follow")
		if errMsg != "" {
			writeJSON(w, 404, map[string]any{"error": errMsg})
			return
		}
		out := map[string]any{}
		for k, v := range res {
			out[k] = v
		}
		out["id"] = topicID
		m := mode
		if m == "" {
			m = "auto"
		}
		out["mode"] = m
		out["elapsed"] = float64(int(time.Since(t0).Seconds()*10+0.5)) / 10
		quotaCommitted = true
		if str(res["kind"]) == "patch" {
			rec, _ := s.Store.ReadTopic(topicID)
			out["spec"] = rec["spec"]
			out["turns"] = rec["turns"]
			out["quality"] = rec["quality"]
			delete(out, "info")
			if info, ok := res["info"]; ok {
				out["info"] = info
			}
		}
		writeJSON(w, 200, out)
		return
	}

	key, _ := llm.APIKey(s.Store.Root)
	base := s.LLMBase
	if base == "" {
		base = llm.DefaultBase
	}
	model := s.Model
	if model == "" {
		model = "opencode-go/deepseek-v4.1-flash"
	}
	client := llm.NewClient(base, key, model, 240*time.Second)

	st := s.Store.Settings()
	pages := any(nil)
	if g, ok := st["generate"].(map[string]any); ok {
		pages = g["pages"]
	}

	knowns := stringList(body["knowns"], 6, 40)
	stuck := clipRunes(strings.TrimSpace(str(body["stuck"])), 120)
	extra := ""
	if len(knowns) > 0 || stuck != "" {
		extra = "【学习者背景】"
		if len(knowns) > 0 {
			extra += "\n我已经知道：" + strings.Join(knowns, "、") + "。请在讲解里先把新知识挂到这些已知概念上（第一页就点明关系）；不要重复解释它们。"
		}
		if stuck != "" {
			extra += "\n我最卡的是：" + stuck + "。正文必须正面回答这一点。"
		}
	}
	sourceIDs := stringList(body["sourceIds"], 3, 24)
	sourceRecs, sourceRefs, sourceExtra := s.collectSources(sourceIDs)
	if sourceExtra != "" {
		extra += "\n\n" + sourceExtra
	}
	res, err := generate.RunWithExtra(client, q, pages, extra)
	if err != nil {
		writeJSON(w, 200, map[string]any{"error": "upstream_unavailable",
			"message": "模型没给出可用结果：" + err.Error()})
		return
	}
	spec := res.Spec
	anchorStats, anchorWarn := verifyAnchors(spec, sourceRecs)
	if len(anchorWarn) > 0 {
		res.Warnings = append(res.Warnings, anchorWarn...)
	}
	if sourceRefs == nil {
		sourceRefs = []sourceRef{}
	}

	now := float64(time.Now().Unix())
	id := store.NewTopicID()
	tags, _ := spec["tags"].([]any)
	if tags == nil {
		tags = []any{}
	}
	nodes, _ := spec["nodes"].([]any)
	steps, _ := spec["steps"].([]any)
	addedNodes := make([]any, 0, len(nodes))
	for _, n := range nodes {
		if m, ok := n.(map[string]any); ok {
			addedNodes = append(addedNodes, m["id"])
		}
	}
	addedSteps := make([]any, len(steps))
	for i := range steps {
		addedSteps[i] = i
	}

	rec := map[string]any{
		"v": 2, "id": id, "question": q, "createdAt": now, "updatedAt": now,
		"knowns": knowns, "stuck": stuck,
		"tags": tags, "spec": spec,
		"sourceIds": sourceIDs, "sources": sourceRefs, "anchorStats": anchorStats,
		"turns": []any{map[string]any{
			"id": "t1", "q": q, "at": now, "kind": "initial",
			"addedNodes": addedNodes, "addedSteps": addedSteps,
		}},
		"edits": []any{}, "reviews": []any{},
		"intervalDays": 0, "nextReviewAt": now + 86400, "myNote": "",
	}
	if err := s.Store.SaveTopic(id, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}

	quotaCommitted = true
	cid := "c" + strings.ReplaceAll(id, "-", "")
	title := str(spec["title"])
	summary := str(spec["summary"])
	card := map[string]any{
		"id": cid, "name": clipRunes(title, 40), "aliases": []any{clipRunes(q, 60)},
		"oneLine": clipRunes(summary, 80), "topicId": id,
		"systems": []any{}, "links": []any{}, "sources": []any{},
		"status":    store.ConceptStatus(rec),
		"origin":    map[string]any{"question": q, "at": now},
		"createdAt": now,
	}
	if err := s.Store.SaveConcept(cid, card); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}

	writeJSON(w, 200, map[string]any{"id": id, "conceptId": cid, "spec": spec,
		"sources": sourceRefs, "anchorStats": anchorStats,
		"warnings": res.Warnings, "attempts": res.Attempts})
}

func clipRunes(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n])
}

// parseJSONObject：从模型输出里抠出第一个 JSON 对象。
func parseJSONObject(raw string) (map[string]any, error) {
	i := strings.Index(raw, "{")
	j := strings.LastIndex(raw, "}")
	if i < 0 || j <= i {
		return nil, fmt.Errorf("no json")
	}
	var m map[string]any
	if err := json.Unmarshal([]byte(raw[i:j+1]), &m); err != nil {
		return nil, err
	}
	return m, nil
}

// stringList：把 JSON 里的字符串数组（或 {name} 对象数组）裁成去重、限长的字符串切片。
func stringList(v any, maxN, width int) []string {
	out := []string{}
	seen := map[string]bool{}
	arr, _ := v.([]any)
	for _, it := range arr {
		s := strings.TrimSpace(str(it))
		if m, ok := it.(map[string]any); ok {
			s = strings.TrimSpace(str(m["name"]))
			if s == "" {
				s = strings.TrimSpace(str(m["label"]))
			}
		}
		s = strings.TrimSpace(clipRunes(s, width))
		if s == "" || seen[s] {
			continue
		}
		seen[s] = true
		out = append(out, s)
		if len(out) >= maxN {
			break
		}
	}
	return out
}

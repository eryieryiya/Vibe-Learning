package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"vibe-learning/internal/generate"
	"vibe-learning/internal/llm"
	"vibe-learning/internal/store"
)

// 两段式流式生成：先返回骨架（outline 事件，图上可先画出来），再逐页 SSE 推送正文（page 事件）。
// 每条 page 都先落盘，因此客户端断开后重新打开话题也能看到已生成的进度与 "generating" 标记。

func (s *Server) askStream(w http.ResponseWriter, r *http.Request) {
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
	if mode == "follow" || strings.TrimSpace(str(body["topicId"])) != "" {
		writeJSON(w, 400, map[string]any{"error": "stream_new_only", "message": "流式只支持新话题；追问请用 /api/ask"})
		return
	}
	releaseQuota, quotaOK := s.reserveQuota(w, r)
	if !quotaOK {
		return
	}
	quotaCommitted := false
	defer func() { releaseQuota(quotaCommitted) }()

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
	var pages any
	if g, ok := st["generate"].(map[string]any); ok {
		pages = g["pages"]
	}
	knowns := stringList(body["knowns"], 6, 40)
	stuck := clipRunes(strings.TrimSpace(str(body["stuck"])), 120)
	extra := ""
	if len(knowns) > 0 || stuck != "" {
		extra = "【学习者背景】"
		if len(knowns) > 0 {
			extra += "\n我已经知道：" + strings.Join(knowns, "、") + "。请把新知识挂到这些已知概念上（第一页就点明关系）；不要重复解释它们。"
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
	if sourceIDs == nil {
		sourceIDs = []string{}
	}
	// 第一段：骨架（这一步完成前不进 SSE，失败按旧格式返回 JSON）
	outline, err := generate.Outline(client, q, pages, extra)
	if err != nil {
		writeJSON(w, 200, map[string]any{"error": "upstream_unavailable", "message": "模型没给出可用结果：" + err.Error()})
		return
	}
	spec := outline.Spec
	anchorStats, anchorWarn := verifyAnchors(spec, sourceRecs)
	if len(anchorWarn) > 0 {
		outline.Warnings = append(outline.Warnings, anchorWarn...)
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
		"knowns": knowns, "stuck": stuck, "tags": tags, "spec": spec,
		"sourceIds": sourceIDs, "sources": sourceRefs, "anchorStats": anchorStats,
		"turns": []any{map[string]any{
			"id": "t1", "q": q, "at": now, "kind": "initial",
			"addedNodes": addedNodes, "addedSteps": addedSteps,
		}},
		"edits": []any{}, "reviews": []any{},
		"intervalDays": 0, "nextReviewAt": now + 86400, "myNote": "",
		"generating": true,
	}
	_ = os.MkdirAll(s.Store.TopicsDir(), 0o755)
	_ = os.MkdirAll(s.Store.ConceptsDir(), 0o755)
	if err := s.Store.SaveTopic(id, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	quotaCommitted = true

	flusher, _ := w.(http.Flusher)
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(200)
	send := func(ev string, payload any) {
		b, _ := json.Marshal(payload)
		_, _ = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", ev, b)
		if flusher != nil {
			flusher.Flush()
		}
	}
	send("outline", map[string]any{"id": id, "spec": spec, "warnings": outline.Warnings, "sources": sourceRefs, "anchorStats": anchorStats})

	// 第二段：逐页补正文并落盘
	for i := range steps {
		detail, pts, derr := generate.PageDetail(client, spec, i)
		if derr != nil {
			send("page_error", map[string]any{"index": i, "message": "这一页生成失败：" + derr.Error()})
			continue
		}
		if m, ok := steps[i].(map[string]any); ok {
			m["detail"] = detail
			m["points"] = pts
		}
		rec["updatedAt"] = float64(time.Now().Unix())
		_ = s.Store.SaveTopic(id, rec)
		send("page", map[string]any{"index": i, "detail": detail, "points": pts})
	}
	rec["generating"] = false
	rec["updatedAt"] = float64(time.Now().Unix())
	if err := s.Store.SaveTopic(id, rec); err != nil {
		send("error", map[string]any{"message": err.Error()})
		return
	}
	cid := "c" + strings.ReplaceAll(id, "-", "")
	card := map[string]any{
		"id": cid, "name": clipRunes(str(spec["title"]), 40), "aliases": []any{clipRunes(q, 60)},
		"oneLine": clipRunes(str(spec["summary"]), 80), "topicId": id,
		"systems": []any{}, "links": []any{}, "sources": []any{},
		"status":    store.ConceptStatus(rec),
		"origin":    map[string]any{"question": q, "at": now},
		"createdAt": now,
	}
	_ = s.Store.SaveConcept(cid, card)
	send("done", map[string]any{"id": id, "conceptId": cid})
}

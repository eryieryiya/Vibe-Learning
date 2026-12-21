package api

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// 学习顾问：只读的 tool-calling 循环。
// 模型输出 JSON 决定调用哪个工具，Go 执行并把结果回填；工具只读（到期、话题、统计、搜索），不改数据、不访问外网。

const agentSystemPrompt = `你是 Vibe-Learning 的学习顾问。你要结合用户的真实学习数据，给出一段可执行的中文建议（不超过 180 字）。
规则：
1. 需要数据时必须调用工具，不能猜。每次只输出一行 JSON：{"tool":"工具名","args":{...}}。
2. 可用工具：due_list（到期复习，无参数）、topic_list（最近话题，无参数）、stats（学习统计，无参数）、search（按关键词找话题，args:{"query":"..."}）。
3. 信息足够后输出：{"final":"..."}；final 里只给建议，不要提工具名。
4. 最多调用 4 次工具；工具报错就换方法或直接给 final。`

type agentStep struct {
	Tool   string         `json:"tool"`
	Args   map[string]any `json:"args,omitempty"`
	Result string         `json:"result"`
}

func asStr(v any) string { s, _ := v.(string); return s }

func extractAgentJSON(raw string) (map[string]any, bool) {
	if obj, err := parseJSONObject(raw); err == nil && obj != nil {
		return obj, true
	}
	i := strings.Index(raw, "{")
	j := strings.LastIndex(raw, "}")
	if i >= 0 && j > i {
		if obj, err := parseJSONObject(raw[i : j+1]); err == nil && obj != nil {
			return obj, true
		}
	}
	return nil, false
}

func (s *Server) agentRunTool(name string, args map[string]any) (string, string) {
	switch name {
	case "due_list":
		items := s.Store.DueList()
		out := []map[string]any{}
		for i, it := range items {
			if i >= 10 {
				break
			}
			out = append(out, map[string]any{"title": asStr(it["title"]), "question": asStr(it["question"]), "due": it["due"]})
		}
		if len(out) == 0 {
			return "没有到期复习", ""
		}
		raw, _ := json.Marshal(out)
		return string(raw), ""
	case "topic_list":
		items, err := s.Store.ListTopics()
		if err != nil {
			return "", "读取话题失败"
		}
		if len(items) > 15 {
			items = items[:15]
		}
		out := []map[string]any{}
		for _, t := range items {
			out = append(out, map[string]any{"id": t.ID, "title": t.Title, "question": t.Question, "steps": t.Steps, "due": t.Due, "reviews": t.Reviews})
		}
		raw, _ := json.Marshal(out)
		return string(raw), ""
	case "stats":
		st := s.Store.Stats()
		raw, _ := json.Marshal(st)
		if len(raw) > 1500 {
			raw = append(raw[:1500], []byte("…")...)
		}
		return string(raw), ""
	case "search":
		q := strings.ToLower(strings.TrimSpace(asStr(args["query"])))
		if q == "" {
			return "", "缺少 query"
		}
		items, _ := s.Store.ListTopics()
		out := []map[string]any{}
		for _, t := range items {
			if strings.Contains(strings.ToLower(t.Title+" "+t.Question+" "+strings.Join(t.Tags, " ")), q) {
				out = append(out, map[string]any{"id": t.ID, "title": t.Title})
				if len(out) >= 5 {
					break
				}
			}
		}
		raw, _ := json.Marshal(out)
		return string(raw), ""
	}
	return "", "未知工具（可用：due_list、topic_list、stats、search）"
}

func (s *Server) agentPlan(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, 405, map[string]any{"error": "POST only"})
		return
	}
	var body struct {
		Goal string `json:"goal"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 8<<10)).Decode(&body); err != nil {
		writeJSON(w, 400, map[string]any{"error": "bad json", "message": "请求格式不对"})
		return
	}
	goal := strings.TrimSpace(body.Goal)
	if goal == "" {
		goal = "按现在的复习进度，帮我排今天的学习"
	}
	if len([]rune(goal)) > 200 {
		goal = string([]rune(goal)[:200])
	}
	start := time.Now()
	prompt := "用户目标：" + goal + "\n请开始。"
	steps := []agentStep{}
	answer := ""
	cl := s.clientWith(s.Model, 60)
	for i := 0; i < 5; i++ {
		out, err := cl.Complete(agentSystemPrompt, prompt)
		if err != nil {
			writeJSON(w, 502, map[string]any{"error": "upstream_unavailable", "message": "模型暂时不可用，请稍后再试"})
			return
		}
		obj, ok := extractAgentJSON(out)
		if !ok {
			answer = strings.TrimSpace(out)
			break
		}
		if f := strings.TrimSpace(asStr(obj["final"])); f != "" {
			answer = f
			break
		}
		name := strings.TrimSpace(asStr(obj["tool"]))
		if name == "" {
			answer = strings.TrimSpace(out)
			break
		}
		args, _ := obj["args"].(map[string]any)
		res, errMsg := s.agentRunTool(name, args)
		preview := res
		if len([]rune(preview)) > 500 {
			preview = string([]rune(preview)[:500]) + "…"
		}
		steps = append(steps, agentStep{Tool: name, Args: args, Result: preview})
		if errMsg != "" {
			prompt += fmt.Sprintf("\n上一步调用 %s 失败：%s。请修正或直接输出 {\"final\":\"...\"}。", name, errMsg)
		} else {
			prompt += fmt.Sprintf("\n工具 %s 返回：%s\n下一步：继续调用工具（还剩 %d 次）或输出 {\"final\":\"...\"}。", name, preview, 4-i)
		}
	}
	if answer == "" {
		answer = "（模型没有给出 final，以上是工具调用记录，供你参考。）"
	}
	writeJSON(w, 200, map[string]any{
		"answer":    answer,
		"steps":     steps,
		"elapsedMs": time.Since(start).Milliseconds(),
		"model":     s.Model,
	})
}

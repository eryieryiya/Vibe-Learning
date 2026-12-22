package api

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

// 学习顾问：只读工具 + 一个"提案"工具。
// 模型输出 JSON 决定调用哪个工具，Go 执行并把结果回填；写操作只生成 proposals，
// 必须由用户在前端点确认，再走 /api/agent/apply 才落地。

const agentSystemPrompt = `你是 Vibe-Learning 的学习顾问。你要结合用户的真实学习数据，给出一段可执行的中文建议（不超过 180 字）。
规则：
1. 需要数据时必须调用工具，不能猜。每次只输出一行 JSON：{"tool":"工具名","args":{...}}。
2. 可用工具：
   - due_list（到期复习，无参数）
   - topic_list（最近话题，无参数）
   - stats（学习统计，无参数）
   - search（按关键词找话题，args:{"query":"..."}）
   - propose_slots（只提出学习时段建议，用户确认后才写入；args:{"slots":[{"weekday":1,"time":"20:00","minutes":45}]}，weekday 0=周日 … 6=周六，时间为 24 小时制 HH:MM，周一至周日至少一段）
3. 信息足够后输出：{"final":"..."}；final 里只给建议，不要提工具名。
4. 最多调用 4 次工具；工具报错就换方法或直接给 final。`

type agentStep struct {
	Tool   string         `json:"tool"`
	Args   map[string]any `json:"args,omitempty"`
	Result string         `json:"result"`
}

type agentProposal struct {
	Action string      `json:"action"`
	Title  string      `json:"title"`
	Slots  []studySlot `json:"slots,omitempty"`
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

func (s *Server) agentRunTool(name string, args map[string]any, proposals *[]agentProposal) (string, string) {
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
	case "propose_slots":
		raw, _ := json.Marshal(args["slots"])
		var in []studySlot
		if err := json.Unmarshal(raw, &in); err != nil {
			return "", "slots 格式不对：需要数组，元素含 weekday/time/minutes"
		}
		out, errMsg := normSlots(in)
		if errMsg != "" {
			return "", errMsg
		}
		*proposals = append(*proposals, agentProposal{
			Action: "set_slots",
			Title:  fmt.Sprintf("设置 %d 个每周学习时段（不会自动写入）", len(out)),
			Slots:  out,
		})
		return "已生成提案，等待用户确认后写入；不要在 final 里声称已设置", ""
	}
	return "", "未知工具（可用：due_list、topic_list、stats、search、propose_slots）"
}

// agentRun 是核心循环，complete 可注入（线上是 llm.Client.Complete，测试是脚本假模型）。
func (s *Server) agentRun(goal string, complete func(system, prompt string) (string, error)) (string, []agentStep, []agentProposal, error) {
	prompt := "用户目标：" + goal + "\n请开始。"
	steps := []agentStep{}
	proposals := []agentProposal{}
	answer := ""
	for i := 0; i < 5; i++ {
		out, err := complete(agentSystemPrompt, prompt)
		if err != nil {
			return "", steps, proposals, err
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
		res, errMsg := s.agentRunTool(name, args, &proposals)
		preview := res
		if errMsg != "" {
			preview = "错误：" + errMsg
		}
		if len([]rune(preview)) > 500 {
			preview = string([]rune(preview)[:500]) + "…"
		}
		steps = append(steps, agentStep{Tool: name, Args: args, Result: preview})
		if errMsg != "" {
			prompt += fmt.Sprintf("\n上一步调用 %s 失败：%s。请修正或直接输出 {\"final\":\"...\"}。", name, errMsg)
		} else {
			prompt += fmt.Sprintf("\n工具 %s 返回：%s\n下一步：继续调用工具（还剩 %d 次）或输出 {\"final\":\"...\"}。", name, preview, 3-i)
		}
	}
	if answer == "" {
		answer = "（模型没有给出 final，以上是工具调用记录，供你参考。）"
	}
	return answer, steps, proposals, nil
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
	quotaCommitted := false
	if s.AuthOn {
		releaseQuota, quotaOK := s.reserveQuota(w, r)
		if !quotaOK {
			return
		}
		defer func() { releaseQuota(quotaCommitted) }()
	}
	start := time.Now()
	cl := s.clientWith(s.Model, 60)
	answer, steps, proposals, err := s.agentRun(goal, cl.Complete)
	if err != nil {
		writeJSON(w, 502, map[string]any{"error": "upstream_unavailable", "message": "模型暂时不可用，请稍后再试"})
		return
	}
	if s.AuthOn {
		quotaCommitted = true
	}
	writeJSON(w, 200, map[string]any{
		"answer":    answer,
		"steps":     steps,
		"proposals": proposals,
		"elapsedMs": time.Since(start).Milliseconds(),
		"model":     s.Model,
	})
}

// agentApply 只执行白名单里的写操作；必须由前端用户确认后调用。
func (s *Server) agentApply(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, 405, map[string]any{"error": "POST only"})
		return
	}
	var body struct {
		Action string      `json:"action"`
		Slots  []studySlot `json:"slots"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 32<<10)).Decode(&body); err != nil {
		writeJSON(w, 400, map[string]any{"error": "bad json"})
		return
	}
	if body.Action != "set_slots" {
		writeJSON(w, 400, map[string]any{"error": "bad action", "message": "只支持 set_slots"})
		return
	}
	out, errMsg := normSlots(body.Slots)
	if errMsg != "" {
		writeJSON(w, 400, map[string]any{"error": errMsg})
		return
	}
	data, _ := json.MarshalIndent(map[string]any{"slots": out}, "", " ")
	if err := os.WriteFile(s.slotsPath(), data, 0o644); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "slots": out})
}

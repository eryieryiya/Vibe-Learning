package generate

import (
	"encoding/json"
	"fmt"
	"strings"

	"vibe-learning/internal/llm"
)

// 两段式生成：先出骨架（outline），再按页补正文（PageDetail）。
// 与原单次生成共用同一套 prompt 风格，只是把 detail 拆到第二次调用里。

func ParseLoose(raw string) (map[string]any, error) {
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

func asString(v any) string {
	s, _ := v.(string)
	return s
}

func trimErr(err error) string {
	if err == nil {
		return ""
	}
	s := err.Error()
	if len(s) > 100 {
		return s[:100]
	}
	return s
}

func normalizeOutline(m map[string]any) error {
	if strings.TrimSpace(asString(m["title"])) == "" {
		return fmt.Errorf("缺 title")
	}
	nodes, _ := m["nodes"].([]any)
	if len(nodes) < 2 {
		return fmt.Errorf("nodes 少于 2 个")
	}
	steps, _ := m["steps"].([]any)
	if len(steps) < 2 {
		return fmt.Errorf("steps 少于 2 页")
	}
	if len(steps) > 8 {
		steps = steps[:8]
		m["steps"] = steps
	}
	n := 0
	for i, st := range steps {
		mm, ok := st.(map[string]any)
		if !ok {
			return fmt.Errorf("第 %d 页不是对象", i+1)
		}
		if strings.TrimSpace(asString(mm["caption"])) == "" {
			return fmt.Errorf("第 %d 页缺 caption", i+1)
		}
		mm["detail"] = ""
		if _, ok := mm["points"].([]any); !ok {
			mm["points"] = []any{}
		}
		if fo, ok := mm["focus"].([]any); !ok || len(fo) == 0 {
			return fmt.Errorf("第 %d 页缺 focus", i+1)
		}
		n++
	}
	if n < 2 {
		return fmt.Errorf("有效页数不足")
	}
	if _, ok := m["edges"].([]any); !ok {
		m["edges"] = []any{}
	}
	if _, ok := m["quiz"].([]any); !ok {
		m["quiz"] = []any{}
	}
	if _, ok := m["nextQuestions"].([]any); !ok {
		m["nextQuestions"] = []any{}
	}
	if _, ok := m["tags"].([]any); !ok {
		m["tags"] = []any{}
	}
	return nil
}

// Outline：第一段，只生成结构与分页提纲，所有页的 detail 置空。
func Outline(client *llm.Client, question string, pages any, extra string) (*Result, error) {
	ask := question
	if e := strings.TrimSpace(extra); e != "" {
		ask = question + "\n\n" + e
	}
	sys := OutlineSystem() + PageHint(pages)
	raw, err := client.Complete(sys, ask)
	if err != nil {
		return nil, err
	}
	m, perr := ParseLoose(raw)
	if perr == nil {
		perr = normalizeOutline(m)
	}
	if perr == nil {
		return &Result{Spec: m, Attempts: 1}, nil
	}
	note := "你上一次的输出无法使用（" + trimErr(perr) + "）。请重新只输出一个合法 JSON 对象，steps 的 detail 必须为空字符串。"
	raw2, err2 := client.Complete(sys, ask+"\n\n"+note)
	if err2 != nil {
		return nil, err2
	}
	m2, err3 := ParseLoose(raw2)
	if err3 == nil {
		err3 = normalizeOutline(m2)
	}
	if err3 != nil {
		return nil, err3
	}
	return &Result{Spec: m2, Attempts: 2}, nil
}

// PageDetail：第二段，为第 idx 页补写正文与要点。
func PageDetail(client *llm.Client, spec map[string]any, idx int) (string, []any, error) {
	steps, _ := spec["steps"].([]any)
	if idx < 0 || idx >= len(steps) {
		return "", nil, fmt.Errorf("page out of range")
	}
	cur, _ := steps[idx].(map[string]any)
	nodes, _ := spec["nodes"].([]any)
	nb := []string{}
	for _, n := range nodes {
		if m, ok := n.(map[string]any); ok {
			nb = append(nb, fmt.Sprintf("%s=%s（%s）", asString(m["id"]), asString(m["label"]), asString(m["plain"])))
		}
	}
	sb := []string{}
	for i, st := range steps {
		if m, ok := st.(map[string]any); ok {
			sb = append(sb, fmt.Sprintf("%d. %s", i+1, asString(m["caption"])))
		}
	}
	focusJSON, _ := json.Marshal(cur["focus"])
	pointsJSON, _ := json.Marshal(cur["points"])
	prompt := fmt.Sprintf("标题：%s\n摘要：%s\n节点：%s\n各页概览：\n%s\n\n现在只写第 %d 页的正文。\n本页 caption：%s\n本页 focus：%s\n大纲给的要点：%s",
		asString(spec["title"]), asString(spec["summary"]), strings.Join(nb, "；"), strings.Join(sb, "\n"),
		idx+1, asString(cur["caption"]), string(focusJSON), string(pointsJSON))
	parse := func(raw string) (string, []any, error) {
		m, err := ParseLoose(raw)
		if err != nil {
			return "", nil, err
		}
		d := strings.TrimSpace(asString(m["detail"]))
		if len([]rune(d)) < 60 {
			return "", nil, fmt.Errorf("detail 太短或为空")
		}
		pts, _ := m["points"].([]any)
		return d, pts, nil
	}
	raw, err := client.Complete(PageSystem(), prompt)
	if err != nil {
		return "", nil, err
	}
	d, pts, err := parse(raw)
	if err != nil {
		raw2, err2 := client.Complete(PageSystem(), prompt+"\n\n上一次输出不可用，请重新只输出 JSON：{\"detail\":\"150-320 字\",\"points\":[\"要点\"]}。")
		if err2 != nil {
			return "", nil, err2
		}
		d, pts, err = parse(raw2)
		if err != nil {
			return "", nil, err
		}
	}
	if len(pts) == 0 {
		pts, _ = cur["points"].([]any)
	}
	return d, pts, nil
}

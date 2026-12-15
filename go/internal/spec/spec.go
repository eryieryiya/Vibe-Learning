// Package spec 负责模型输出的解析与修复：extract_json + validate。
// 规则照搬 server.py 的同名函数，字段名与顺序保持一致。
package spec

import (
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

var jsonBlock = regexp.MustCompile("(?s)```json\\s*(\\{.*?\\})\\s*```")

// ExtractJSON：优先取 ```json 代码块，其次取首尾大括号之间。
func ExtractJSON(text string) (map[string]any, error) {
	raw := ""
	if m := jsonBlock.FindStringSubmatch(text); len(m) > 1 {
		raw = m[1]
	} else {
		i := strings.Index(text, "{")
		j := strings.LastIndex(text, "}")
		if i >= 0 && j > i {
			raw = text[i : j+1]
		} else {
			raw = text
		}
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	if out == nil {
		return nil, errors.New("空 JSON")
	}
	return out, nil
}

func normTone(v any) string {
	switch strings.ToLower(strings.TrimSpace(str(v))) {
	case "main", "input", "output", "warn":
		return strings.ToLower(strings.TrimSpace(str(v)))
	}
	return "main"
}

func str(v any) string {
	if v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return s
	}
	return fmt.Sprint(v)
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n])
}

func toFloat(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case int:
		return float64(n), true
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(n), 64)
		return f, err == nil
	}
	return 0, false
}

// Validate：缺字段补默认值、越界夹取、丢弃悬空边、补 focus。返回 spec、warnings。
func Validate(in map[string]any) (map[string]any, []string, error) {
	spec := map[string]any{}
	for k, v := range in {
		spec[k] = v
	}
	warn := []string{}
	if _, ok := spec["title"]; !ok {
		spec["title"] = "未命名"
	}
	if _, ok := spec["summary"]; !ok {
		spec["summary"] = ""
	}

	rawNodes, _ := spec["nodes"].([]any)
	nodes := make([]any, 0, len(rawNodes))
	seen := map[string]bool{}
	ids := []string{}
	for i, rn := range rawNodes {
		n, ok := rn.(map[string]any)
		if !ok {
			continue
		}
		nid := str(n["id"])
		if nid == "" {
			nid = fmt.Sprintf("n%d", i+1)
		}
		if seen[nid] {
			nid = fmt.Sprintf("%s%d", nid, i)
		}
		seen[nid] = true
		label := str(n["label"])
		if label == "" {
			label = nid
		}
		rec := map[string]any{
			"id":    nid,
			"label": clip(label, 24),
			"plain": clip(str(n["plain"]), 40),
			"tone":  normTone(n["tone"]),
		}
		if n["rank"] != nil {
			if f, ok := toFloat(n["rank"]); ok {
				v := int(f)
				if v < 0 {
					v = 0
				}
				if v > 7 {
					v = 7
				}
				rec["rank"] = v
			}
		}
		if n["order"] != nil {
			if f, ok := toFloat(n["order"]); ok {
				v := int(f)
				if v < 0 {
					v = 0
				}
				if v > 9 {
					v = 9
				}
				rec["order"] = v
			}
		}
		for _, k := range []string{"x", "y"} {
			lo, hi, dflt := 0.08, 0.92, 0.5
			if k == "y" {
				lo, hi = 0.10, 0.90
			}
			f, ok := toFloat(n[k])
			if !ok {
				f = dflt
			}
			if f < lo {
				f = lo
			}
			if f > hi {
				f = hi
			}
			rec[k] = f
		}
		nodes = append(nodes, rec)
		ids = append(ids, nid)
	}
	if len(nodes) < 2 {
		return nil, warn, errors.New("图里少于 2 个节点，模型输出不可用")
	}
	idSet := map[string]bool{}
	for _, id := range ids {
		idSet[id] = true
	}

	rawEdges, _ := spec["edges"].([]any)
	edges := make([]any, 0, len(rawEdges))
	for _, re := range rawEdges {
		e, ok := re.(map[string]any)
		if !ok {
			continue
		}
		a, b := str(e["from"]), str(e["to"])
		if idSet[a] && idSet[b] && a != b {
			edges = append(edges, map[string]any{"from": a, "to": b, "label": clip(str(e["label"]), 16)})
		}
	}
	if len(edges) == 0 {
		warn = append(warn, "模型没给出有效连线，已退化为无箭头版本")
	}

	sortedIDs := append([]string{}, ids...)
	sort.Strings(sortedIDs)

	used := map[string]bool{}
	rawSteps, _ := spec["steps"].([]any)
	steps := make([]any, 0, len(rawSteps))
	for i, rs := range rawSteps {
		s, ok := rs.(map[string]any)
		if !ok {
			continue
		}
		focus := []string{}
		if fs, ok := s["focus"].([]any); ok {
			for _, f := range fs {
				id := str(f)
				if idSet[id] && len(focus) < 6 {
					focus = append(focus, id)
				}
			}
		}
		if len(focus) == 0 {
			n := 2
			if len(sortedIDs) < n {
				n = len(sortedIDs)
			}
			focus = append(focus, sortedIDs[:n]...)
			warn = append(warn, fmt.Sprintf("第 %d 页没有有效 focus，已回退为前两个节点", i+1))
		}
		for _, f := range focus {
			used[f] = true
		}
		detail := strings.TrimSpace(str(s["detail"]))
		if detail == "" {
			detail = strings.TrimSpace(str(s["explain"]))
		}
		pts := []string{}
		if ps, ok := s["points"].([]any); ok {
			for _, p := range ps {
				t := strings.TrimSpace(str(p))
				if t != "" && len(pts) < 5 {
					pts = append(pts, clip(t, 40))
				}
			}
		}
		focusAny := make([]any, len(focus))
		for k, f := range focus {
			focusAny[k] = f
		}
		ptsAny := make([]any, len(pts))
		for k, p := range pts {
			ptsAny[k] = p
		}
		steps = append(steps, map[string]any{"caption": clip(str(s["caption"]), 120), "focus": focusAny,
			"detail": clip(detail, 900), "points": ptsAny})
	}
	if len(steps) == 0 {
		fa := make([]any, len(sortedIDs))
		for k, id := range sortedIDs {
			fa[k] = id
		}
		steps = append(steps, map[string]any{"caption": "整体结构", "focus": fa, "detail": "", "points": []any{}})
		warn = append(warn, "模型没给分页，已退化为单页")
	}
	missing := []string{}
	for _, id := range sortedIDs {
		if !used[id] {
			missing = append(missing, id)
		}
	}
	if len(missing) > 0 {
		warn = append(warn, "部分节点没有被任何一页高亮："+strings.Join(missing, "、"))
		last, _ := steps[len(steps)-1].(map[string]any)
		if last != nil {
			cur, _ := last["focus"].([]any)
			for _, m := range missing {
				dup := false
				for _, c := range cur {
					if str(c) == m {
						dup = true
					}
				}
				if !dup {
					cur = append(cur, m)
				}
			}
			if len(cur) > 8 {
				cur = cur[:8]
			}
			// 与 Python 一样排序去重后再截断
			uniq := map[string]bool{}
			list := []string{}
			for _, c := range cur {
				s := str(c)
				if !uniq[s] {
					uniq[s] = true
					list = append(list, s)
				}
			}
			sort.Strings(list)
			if len(list) > 8 {
				list = list[:8]
			}
			out := make([]any, len(list))
			for k, v := range list {
				out[k] = v
			}
			last["focus"] = out
		}
	}

	quiz := []any{}
	if qs, ok := spec["quiz"].([]any); ok {
		for _, rq := range qs {
			if len(quiz) >= 6 {
				break
			}
			q, ok := rq.(map[string]any)
			if !ok {
				continue
			}
			qq := strings.TrimSpace(str(q["q"]))
			aa := strings.TrimSpace(str(q["a"]))
			if qq != "" && aa != "" {
				quiz = append(quiz, map[string]any{"q": clip(qq, 120), "a": clip(aa, 500)})
			}
		}
	}
	if len(quiz) == 0 {
		warn = append(warn, "模型没给自测题，本篇暂时无法复盘")
	}
	hasDetail := false
	for _, s := range steps {
		if m, ok := s.(map[string]any); ok && str(m["detail"]) != "" {
			hasDetail = true
			break
		}
	}
	if !hasDetail {
		warn = append(warn, "模型没给逐页详解，只剩小结")
	}

	tags := []any{}
	if ts, ok := spec["tags"].([]any); ok {
		for _, t := range ts {
			s := strings.TrimSpace(str(t))
			if s != "" && len(tags) < 6 {
				tags = append(tags, clip(s, 12))
			}
		}
	}

	spec["nodes"] = nodes
	spec["edges"] = edges
	spec["steps"] = steps
	spec["quiz"] = quiz
	spec["tags"] = tags
	return spec, warn, nil
}

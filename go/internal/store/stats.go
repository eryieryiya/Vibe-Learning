package store

import (
	"fmt"
	"sort"
	"time"
)

// Stats 对应 Python 的 stats()。字段名、类型、顺序都按前端用到的来。
func (s *Store) Stats() map[string]any {
	now := float64(time.Now().Unix())
	items, _ := s.ListTopics()

	quality := map[string]int{"pass": 0, "revise": 0, "failed": 0, "pending": 0, "none": 0}
	tags := map[string]int{}
	tagOrder := make([]string, 0)
	reviews, detailN, pages := 0, 0, 0

	recs := make([]map[string]any, 0, len(items))
	for _, t := range items {
		rec, err := s.ReadTopic(t.ID)
		if err != nil {
			rec = map[string]any{}
		}
		recs = append(recs, rec)

		st := "none"
		if q, ok := rec["quality"].(map[string]any); ok {
			if v, ok := q["status"].(string); ok && v != "" {
				st = v
			}
		}
		quality[st]++

		addTag := func(tag string) {
			if _, seen := tags[tag]; !seen {
				tagOrder = append(tagOrder, tag)
			}
			tags[tag]++
		}
		if rs, ok := rec["tags"].([]any); ok && len(rs) > 0 {
			for _, v := range rs {
				if tag, ok := v.(string); ok {
					addTag(tag)
				}
			}
		} else if spec, ok := rec["spec"].(map[string]any); ok {
			if ts, ok := spec["tags"].([]any); ok {
				for _, v := range ts {
					if tag, ok := v.(string); ok {
						addTag(tag)
					}
				}
			}
		}
		if rv, ok := rec["reviews"].([]any); ok {
			reviews += len(rv)
		}
		if spec, ok := rec["spec"].(map[string]any); ok {
			steps, _ := spec["steps"].([]any)
			pages += len(steps)
			for _, st0 := range steps {
				if m, ok := st0.(map[string]any); ok {
					if d, _ := m["detail"].(string); d != "" {
						detailN++
						break
					}
				}
			}
		}
	}

	// 未来 7 天
	upcoming := make([]map[string]any, 7)
	for d := 0; d < 7; d++ {
		t := time.Unix(int64(now)+int64(d)*86400, 0)
		upcoming[d] = map[string]any{"date": t.Format("01-02"), "n": 0, "today": d == 0}
	}
	for i, rec := range recs {
		_ = i
		nxt, ok := numOf(rec["nextReviewAt"])
		if !ok {
			continue
		}
		offset := int((nxt - now) / 86400)
		if offset < 0 {
			offset = 0
		}
		spec, _ := rec["spec"].(map[string]any)
		quiz, _ := spec["quiz"].([]any)
		if offset < 7 && len(quiz) > 0 {
			upcoming[offset]["n"] = upcoming[offset]["n"].(int) + 1
		}
	}

	// 连续学习天数
	have := map[string]bool{}
	for _, rec := range recs {
		rv, _ := rec["reviews"].([]any)
		for _, r := range rv {
			m, _ := r.(map[string]any)
			if m == nil {
				continue
			}
			if at, ok := numOf(m["at"]); ok {
				have[time.Unix(int64(at), 0).Format("2006-01-02")] = true
			}
		}
	}
	streak := 0
	cursor := now
	for {
		key := time.Unix(int64(cursor), 0).Format("2006-01-02")
		if have[key] {
			streak++
			cursor -= 86400
			continue
		}
		break
	}

	// 疑点统计
	dOpen, dStale, dResolved := 0, 0, 0
	for _, rec := range recs {
		ds, _ := rec["doubts"].([]any)
		for _, d := range ds {
			m, _ := d.(map[string]any)
			if m == nil {
				continue
			}
			st, _ := m["status"].(string)
			sta, _ := m["stale"].(bool)
			if st == "open" || st == "investigating" {
				dOpen++
			}
			if sta && st == "open" {
				dStale++
			}
			if st == "resolved" || st == "accepted" || st == "dropped" {
				dResolved++
			}
		}
	}

	// 逾期与今日推荐
	overdue := 0
	var worstLate float64
	var worstTitle, worstID string
	var weakTitle, weakID string
	for i, rec := range recs {
		nxt, ok := numOf(rec["nextReviewAt"])
		iv, ok2 := numOf(rec["intervalDays"])
		if !ok2 || iv < 1 {
			iv = 1
		}
		if ok && now > nxt+iv*86400 {
			late := (now - nxt) / 86400.0
			overdue++
			if late > worstLate {
				worstLate = late
				worstTitle = topicTitle(rec, items[i])
				worstID = items[i].ID
			}
		}
		rv, _ := rec["reviews"].([]any)
		if len(rv) > 0 {
			last, _ := rv[len(rv)-1].(map[string]any)
			if sc, ok := numOf(last["finalScore"]); ok && sc <= 1 {
				if weakID == "" {
					weakTitle = topicTitle(rec, items[i])
					weakID = items[i].ID
				}
			}
		}
	}

	due := s.DueList()
	var focus any
	switch {
	case weakID != "":
		focus = map[string]any{"kind": "weak", "title": weakTitle, "id": weakID, "why": "上次自测没答对"}
	case overdue > 0:
		focus = map[string]any{"kind": "overdue", "title": worstTitle, "id": worstID,
			"why": "已经逾期 " + trimFloat(worstLate) + " 天"}
	case len(due) > 0:
		focus = map[string]any{"kind": "due", "title": due[0]["title"], "id": due[0]["id"], "why": "今天到期"}
	default:
		focus = nil
	}

	// 标签排序
	type kv struct {
		K string
		V int
	}
	pairs := make([]kv, 0, len(tags))
	for _, k := range tagOrder {
		pairs = append(pairs, kv{k, tags[k]})
	}
	sort.SliceStable(pairs, func(i, j int) bool { return pairs[i].V > pairs[j].V })
	tagList := make([][]any, 0, len(pairs))
	for i, p := range pairs {
		if i >= 20 {
			break
		}
		tagList = append(tagList, []any{p.K, p.V})
	}

	return map[string]any{
		"topics":     len(items),
		"withDetail": detailN,
		"due":        len(due),
		"reviews":    reviews,
		"quality":    quality,
		"upcoming":   upcoming,
		"streak":     streak,
		"doubts":     map[string]any{"open": dOpen, "stale": dStale, "resolved": dResolved},
		"overdue":    overdue,
		"focus":      focus,
		"tags":       tagList,
		"pages":      pages,
	}
}

// DueList 对应 Python 的 due_list：有自测题且到期。
func (s *Store) DueList() []map[string]any {
	now := float64(time.Now().Unix())
	items, _ := s.ListTopics()
	out := make([]map[string]any, 0)
	for _, t := range items {
		rec, err := s.ReadTopic(t.ID)
		if err != nil {
			continue
		}
		spec, _ := rec["spec"].(map[string]any)
		quiz, _ := spec["quiz"].([]any)
		if len(quiz) == 0 {
			continue
		}
		nxt, _ := numOf(rec["nextReviewAt"])
		if nxt > now {
			continue
		}
		rv, _ := rec["reviews"].([]any)
		iv, _ := numOf(rec["intervalDays"])
		title := t.Title
		if title == "" {
			title = t.Question
		}
		out = append(out, map[string]any{
			"id": t.ID, "title": title, "question": t.Question,
			"nextReviewAt": rec["nextReviewAt"], "reviews": len(rv), "intervalDays": iv,
		})
	}
	return out
}

func topicTitle(rec map[string]any, t TopicItem) string {
	if spec, ok := rec["spec"].(map[string]any); ok {
		if s, ok := spec["title"].(string); ok && s != "" {
			return s
		}
	}
	if t.Title != "" {
		return t.Title
	}
	return t.Question
}

func numOf(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	}
	return 0, false
}

func trimFloat(f float64) string { return fmt.Sprintf("%.0f", f) }

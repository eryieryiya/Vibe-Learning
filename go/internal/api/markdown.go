package api

import (
	"fmt"
	"strings"
	"time"
)

func ts(t float64) time.Time { return time.Unix(int64(t), 0) }

func nodeMap(spec map[string]any) map[string]map[string]any {
	out := map[string]map[string]any{}
	if ns, ok := spec["nodes"].([]any); ok {
		for _, rn := range ns {
			if n, ok := rn.(map[string]any); ok {
				out[str(n["id"])] = n
			}
		}
	}
	return out
}

// toMarkdown 对应 Python 的 to_markdown：导出给 /api/note/{id} 下载用。
func toMarkdown(rec map[string]any) string {
	spec, _ := rec["spec"].(map[string]any)
	nm := nodeMap(spec)
	title := str(spec["title"])
	if title == "" {
		title = str(rec["question"])
	}
	if title == "" {
		title = "未命名"
	}
	L := []string{"# " + title, ""}
	if sm := str(spec["summary"]); sm != "" {
		L = append(L, "> "+sm, "")
	}
	L = append(L, "- 原始问题："+str(rec["question"]))
	cAt := floatOf(rec["createdAt"])
	if cAt == 0 {
		cAt = float64(time.Now().Unix())
	}
	L = append(L, "- 生成时间："+ts(cAt).Format("2006-01-02 15:04"))
	if revs, ok := rec["reviews"].([]any); ok && len(revs) > 0 {
		last, _ := revs[len(revs)-1].(map[string]any)
		L = append(L, fmt.Sprintf("- 已复盘：%d 次（最近 %s）", len(revs), ts(numOf(last["at"])).Format("2006-01-02")))
	}
	L = append(L, "", "## 分页讲解")
	if steps, ok := spec["steps"].([]any); ok {
		for i, rs := range steps {
			st, _ := rs.(map[string]any)
			if st == nil {
				continue
			}
			heads := []string{}
			if fs, ok := st["focus"].([]any); ok {
				for _, f := range fs {
					if n, ok := nm[str(f)]; ok {
						heads = append(heads, str(n["label"]))
					}
				}
			}
			h := strings.Join(heads, "、")
			if h == "" {
				h = "总览"
			}
			L = append(L, "", fmt.Sprintf("### 第 %d 页 · %s", i+1, h), "")
			if c := str(st["caption"]); c != "" {
				L = append(L, "**"+c+"**", "")
			}
			if d := str(st["detail"]); d != "" {
				L = append(L, d, "")
			}
			if pts, ok := st["points"].([]any); ok {
				for _, p := range pts {
					L = append(L, "- "+str(p))
				}
			}
		}
	}
	if ns, ok := spec["nodes"].([]any); ok && len(ns) > 0 {
		L = append(L, "", "## 术语")
		for _, rn := range ns {
			n, _ := rn.(map[string]any)
			L = append(L, fmt.Sprintf("- **%s** — %s", str(n["label"]), str(n["plain"])))
		}
	}
	if es, ok := spec["edges"].([]any); ok && len(es) > 0 {
		L = append(L, "", "## 关系")
		for _, re := range es {
			e, _ := re.(map[string]any)
			a, b := str(e["from"]), str(e["to"])
			if n, ok := nm[a]; ok {
				a = str(n["label"])
			}
			if n, ok := nm[b]; ok {
				b = str(n["label"])
			}
			s := "- " + a + " → " + b
			if lbl := str(e["label"]); lbl != "" {
				s += "（" + lbl + "）"
			}
			L = append(L, s)
		}
	}
	if qs, ok := spec["quiz"].([]any); ok && len(qs) > 0 {
		L = append(L, "", "## 自测")
		for i, rq := range qs {
			q, _ := rq.(map[string]any)
			L = append(L, fmt.Sprintf("%d. %s", i+1, str(q["q"])), "   - 参考答案："+str(q["a"]))
		}
	}
	if mn := str(rec["myNote"]); mn != "" {
		L = append(L, "", "## 我的理解", "", mn)
	}
	L = append(L, "", "---", "由 Vibe-Learning 生成 · "+str(rec["id"]))
	return strings.Join(L, "\n")
}

// noteMarkdown 对应 Python 的 note_markdown：落盘到 data/notes/ 用。
func noteMarkdown(rec map[string]any) string {
	spec, _ := rec["spec"].(map[string]any)
	nm := nodeMap(spec)
	labels := map[string]bool{}
	if ns, ok := spec["nodes"].([]any); ok {
		for _, rn := range ns {
			if n, ok := rn.(map[string]any); ok && str(n["label"]) != "" {
				labels[str(n["label"])] = true
			}
		}
	}
	q, _ := rec["quality"].(map[string]any)
	tags := []string{}
	if ts_, ok := rec["tags"].([]any); ok && len(ts_) > 0 {
		for _, t := range ts_ {
			tags = append(tags, str(t))
		}
	} else if ts_, ok := spec["tags"].([]any); ok {
		for _, t := range ts_ {
			tags = append(tags, str(t))
		}
	}
	L := []string{"---"}
	L = append(L, "id: "+str(rec["id"]))
	L = append(L, "tags: ["+strings.Join(tags, ", ")+"]")
	cAt := floatOf(rec["createdAt"])
	if cAt == 0 {
		cAt = float64(time.Now().Unix())
	}
	L = append(L, "created: "+ts(cAt).Format("2006-01-02"))
	if len(q) > 0 {
		sc, _ := q["scores"].(map[string]any)
		get := func(k string) string {
			if v, ok := sc[k]; ok && v != nil {
				return fmt.Sprint(v)
			}
			return "-"
		}
		L = append(L, fmt.Sprintf("quality: %s（准确 %s / 深度 %s / 清晰 %s）",
			str(q["status"]), get("accuracy"), get("depth"), get("clarity")))
	}
	revs, _ := rec["reviews"].([]any)
	if len(revs) > 0 {
		L = append(L, fmt.Sprintf("reviews: %d 次，下次 %s", len(revs), ts(floatOf(rec["nextReviewAt"])).Format("2006-01-02")))
	}
	L = append(L, "---", "")
	title := str(spec["title"])
	if title == "" {
		title = str(rec["question"])
	}
	if title == "" {
		title = "未命名"
	}
	L = append(L, "# "+title, "")
	if sm := str(spec["summary"]); sm != "" {
		L = append(L, "> "+sm, "")
	}
	L = append(L, "- 原始问题："+str(rec["question"]), "")
	steps, _ := spec["steps"].([]any)
	if len(steps) > 0 {
		L = append(L, "## 大纲")
		for i, rs := range steps {
			st, _ := rs.(map[string]any)
			c := str(st["caption"])
			if c == "" {
				c = fmt.Sprintf("第 %d 页", i+1)
			}
			L = append(L, fmt.Sprintf("%d. %s", i+1, c))
		}
		L = append(L, "")
	}
	for i, rs := range steps {
		st, _ := rs.(map[string]any)
		heads := []string{}
		if fs, ok := st["focus"].([]any); ok {
			for _, f := range fs {
				if n, ok := nm[str(f)]; ok {
					heads = append(heads, str(n["label"]))
				}
			}
		}
		h := str(st["caption"])
		if h == "" {
			h = strings.Join(heads, "、")
		}
		if h == "" {
			h = fmt.Sprintf("第 %d 页", i+1)
		}
		L = append(L, fmt.Sprintf("## %d. %s", i+1, h), "")
		if d := str(st["detail"]); d != "" {
			L = append(L, d, "")
		}
		if pts, ok := st["points"].([]any); ok && len(pts) > 0 {
			for _, p := range pts {
				L = append(L, "- "+str(p))
			}
			L = append(L, "")
		}
	}
	if ns, ok := spec["nodes"].([]any); ok && len(ns) > 0 {
		L = append(L, "## 术语")
		for _, rn := range ns {
			n, _ := rn.(map[string]any)
			lab := str(n["label"])
			link := ""
			if labels[lab] {
				link = " → [[" + lab + "]]"
			}
			L = append(L, fmt.Sprintf("- **%s** — %s%s", lab, str(n["plain"]), link))
		}
		L = append(L, "")
	}
	if es, ok := spec["edges"].([]any); ok && len(es) > 0 {
		L = append(L, "## 关系")
		for _, re := range es {
			e, _ := re.(map[string]any)
			a, b := str(e["from"]), str(e["to"])
			if n, ok := nm[a]; ok {
				a = str(n["label"])
			}
			if n, ok := nm[b]; ok {
				b = str(n["label"])
			}
			s := "- " + a + " → " + b
			if lbl := str(e["label"]); lbl != "" {
				s += "（" + lbl + "）"
			}
			L = append(L, s)
		}
		L = append(L, "")
	}
	turns, _ := rec["turns"].([]any)
	if len(turns) > 1 {
		L = append(L, "## 追问记录")
		for i, rt := range turns {
			t, _ := rt.(map[string]any)
			when := ts(numOf(t["at"])).Format("01-02 15:04")
			L = append(L, fmt.Sprintf("- **Q%d**（%s）%s", i+1, when, str(t["q"])))
			if str(t["kind"]) == "chat" && str(t["answer"]) != "" {
				L = append(L, "  > "+clipRunes(strings.ReplaceAll(str(t["answer"]), "\n", " "), 200))
			} else if an, ok := t["addedNodes"].([]any); ok && len(an) > 0 {
				names := []string{}
				for _, x := range an {
					if n, ok := nm[str(x)]; ok {
						names = append(names, str(n["label"]))
					}
				}
				L = append(L, "  > 新增："+strings.Join(names, "、"))
			}
		}
		L = append(L, "")
	}
	if qs, ok := spec["quiz"].([]any); ok && len(qs) > 0 {
		L = append(L, "## 自测")
		for i, rq := range qs {
			q, _ := rq.(map[string]any)
			L = append(L, fmt.Sprintf("%d. %s", i+1, str(q["q"])), "   - 参考答案："+str(q["a"]))
		}
		L = append(L, "")
	}
	if len(revs) > 0 {
		L = append(L, "## 我的作答")
		tail := revs
		if len(tail) > 10 {
			tail = tail[len(tail)-10:]
		}
		for _, rr := range tail {
			r, _ := rr.(map[string]any)
			when := ts(numOf(r["at"])).Format("01-02")
			ov := ""
			if b, ok := r["override"].(bool); ok && b {
				ov = "（我覆盖）"
			}
			L = append(L, fmt.Sprintf("- %s 第 %d 题 %d 分%s", when, intOf(r["qIndex"])+1, intOf(r["finalScore"]), ov))
		}
		L = append(L, "")
	}
	if mn := str(rec["myNote"]); mn != "" {
		L = append(L, "## 我的理解", "", mn, "")
	}
	edits, _ := rec["edits"].([]any)
	if len(edits) > 0 {
		L = append(L, "## 修订记录", "")
		srcMap := map[string]string{"turn": "追问", "critic": "质检", "daily": "每日复检", "user": "手改", "rollback": "回滚"}
		tail := edits
		if len(tail) > 8 {
			tail = tail[len(tail)-8:]
		}
		for _, re := range tail {
			e, _ := re.(map[string]any)
			src := str(e["source"])
			if v, ok := srcMap[src]; ok {
				src = v
			}
			L = append(L, fmt.Sprintf("- %s 第 %d 页 · %s · %s",
				ts(numOf(e["at"])).Format("01-02 15:04"), intOf(e["stepIndex"])+1, src, clipRunes(str(e["reason"]), 40)))
		}
		L = append(L, "")
	}
	L = append(L, "---", "由 Vibe-Learning 生成 · "+str(rec["id"]))
	return strings.Join(L, "\n")
}

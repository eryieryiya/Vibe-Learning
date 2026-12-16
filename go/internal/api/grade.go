package api

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"vibe-learning/internal/generate"
)

// gradeAnswer 对应 Python 的 grade_answer / _norm_grade / detail_context。
// 返回 nil 表示模型不可用，上层降级为「请自评」。
func (s *Server) gradeAnswer(question, ref, context, answer string) map[string]any {
	st := s.Store.Settings()
	grading, _ := st["grading"].(map[string]any)
	if grading == nil {
		return nil
	}
	if b, ok := grading["enabled"].(bool); ok && !b {
		return nil
	}
	if strings.TrimSpace(answer) == "" {
		return map[string]any{"score": 0, "verdict": "空白", "covered": []string{}, "missing": []string{},
			"correction": "没有作答", "model": "rule", "rubric": "v1", "elapsed": 0.0}
	}
	prompt := "问题：" + question + "\n\n参考答案：" + ref +
		"\n\n相关讲解（供你判断用，不必全部覆盖）：\n" + context +
		"\n\n学生答案：" + strings.TrimSpace(answer)

	models := []string{}
	main := str(grading["model"])
	if main == "" {
		main = str(nil)
	}
	models = append(models, main)
	gen, _ := st["generate"].(map[string]any)
	fallback := str(gen["model"])
	if fallback != "" && fallback != main {
		models = append(models, fallback)
	}
	timeout := intOf(grading["timeout"])
	if timeout <= 0 {
		timeout = 30
	}
	t0 := time.Now()
	for i, model := range models {
		if model == "" {
			continue
		}
		cl := s.clientWith(model, timeout)
		raw, err := cl.Complete(generate.GradeSystem(), prompt)
		if err != nil {
			continue
		}
		out := normGrade(raw)
		if out == nil {
			continue
		}
		out["model"] = model
		out["rubric"] = "v1"
		out["fallback"] = i > 0
		out["elapsed"] = float64(int(time.Since(t0).Seconds()*10+0.5)) / 10
		return out
	}
	return nil
}

// normGrade 解析模型返回并夹取字段；不可解析返回 nil。
func normGrade(raw string) map[string]any {
	var data map[string]any
	i := strings.Index(raw, "{")
	j := strings.LastIndex(raw, "}")
	if i < 0 || j <= i {
		return nil
	}
	if json.Unmarshal([]byte(raw[i:j+1]), &data) != nil {
		return nil
	}
	sf, ok := toF(data["score"])
	if !ok {
		return nil
	}
	score := int(sf + 0.5)
	if score < 0 {
		score = 0
	}
	if score > 3 {
		score = 3
	}
	strs := func(key string, capN, width int) []string {
		out := []string{}
		if arr, ok := data[key].([]any); ok {
			for _, x := range arr {
				if len(out) >= capN {
					break
				}
				t := strings.TrimSpace(clipRunes(str(x), width))
				if t != "" {
					out = append(out, t)
				}
			}
		}
		return out
	}
	return map[string]any{
		"score":      score,
		"verdict":    clipRunes(str(data["verdict"]), 8),
		"covered":    strs("covered", 4, 60),
		"missing":    strs("missing", 3, 60),
		"correction": clipRunes(str(data["correction"]), 160),
	}
}

// detailContext 对应 Python 的 detail_context：各页正文拼给评分员当上下文。
func detailContext(spec map[string]any) string {
	parts := []string{}
	if steps, ok := spec["steps"].([]any); ok {
		for i, rs := range steps {
			st, ok := rs.(map[string]any)
			if !ok {
				continue
			}
			d := strings.TrimSpace(str(st["detail"]))
			if d != "" {
				parts = append(parts, fmt.Sprintf("第%d页：%s", i+1, d))
			}
		}
	}
	out := strings.Join(parts, "\n")
	if out == "" {
		out = str(spec["summary"])
	}
	return clipRunes(out, 1600)
}

// isAutoTruthy：Python 判定 r.get("auto")；自动评分写字典，自评写 None。
func isAutoTruthy(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case map[string]any:
		return len(x) > 0
	case string:
		return x != ""
	}
	return true
}

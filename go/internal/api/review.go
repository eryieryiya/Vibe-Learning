package api

import (
	"encoding/json"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"vibe-learning/internal/fsrs"
	"vibe-learning/internal/store"
)

// review 对应 Python 的 handle_review：只做自评分支（没有自动评分模型）。
// 评分、排期、轮次推进、覆盖规则逐条平移，字段名不变。
func (s *Server) review(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, 405, map[string]any{"error": "POST only"})
		return
	}
	var body map[string]any
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, 400, map[string]any{"error": "bad json"})
		return
	}
	id := str(body["id"])
	rec, err := s.Store.ReadTopic(id)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "no such topic"})
		return
	}
	spec, _ := rec["spec"].(map[string]any)
	quiz, _ := spec["quiz"].([]any)
	qi := intOf(body["qIndex"])
	answer := str(body["answer"])
	if len(answer) > 2000 {
		answer = answer[:2000]
	}

	rawScore, hasScore := body["selfScore"]
	if !hasScore {
		rawScore, hasScore = body["score"]
	}
	var auto map[string]any
	score := 0
	source := "self"
	if !hasScore || rawScore == nil {
		// 自动评分：越界题号先挡掉，再交给 grade_answer；模型不可用则请前端自评
		if qi < 0 || qi >= len(quiz) {
			writeJSON(w, 400, map[string]any{"error": "no such question"})
			return
		}
		q, _ := quiz[qi].(map[string]any)
		auto = s.gradeAnswer(str(rec["question"]), str(q["a"]), detailContext(spec), answer)
		if auto == nil {
			writeJSON(w, 200, map[string]any{"ok": false, "source": "self",
				"message": "自动评分不可用，请自评"})
			return
		}
		score = intOf(auto["score"])
		source = "auto"
	} else {
		score = intOf(rawScore)
		if score < 1 || score > 3 {
			writeJSON(w, 400, map[string]any{"error": "selfScore must be 1-3"})
			return
		}
	}

	reviews, _ := rec["reviews"].([]any)
	overrode := false
	overRound := 0
	now := float64(time.Now().Unix())

	// 刚被自动评过（15 分钟内）→ 视为覆盖，改那一条
	for i := len(reviews) - 1; i >= 0; i-- {
		m, _ := reviews[i].(map[string]any)
		if m == nil {
			continue
		}
		if intOf(m["qIndex"]) == qi && isAutoTruthy(m["auto"]) && now-floatOf(m["at"]) < 900 {
			m["override"] = true
			m["selfScore"] = score
			m["finalScore"] = score
			overRound = intOf(m["round"])
			if overRound == 0 {
				overRound = 1
			}
			overrode = true
			break
		}
	}

	st := s.Store.Settings()
	prev := intOf(rec["intervalDays"])
	reviewCfg, _ := st["review"].(map[string]any)
	easeCfg, _ := reviewCfg["ease"].(map[string]any)
	ef := floatOf(rec["ease"])
	if ef == 0 {
		ef = floatOf(easeCfg["start"])
	}
	rnd := intOf(rec["round"])
	if rnd == 0 {
		rnd = 1
	}
	if overRound > 0 {
		rnd = overRound
	}

	if !overrode {
		entry := map[string]any{
			"at": now, "qIndex": qi, "answer": answer, "round": rnd,
			"auto": auto, "selfScore": nil, "override": false,
			"finalScore": score, "source": source, "policy": nil,
		}
		if auto == nil {
			entry["selfScore"] = score
		}
		reviews = append(reviews, entry)
		rec["reviews"] = reviews
	}

	total := len(quiz)
	answeredSet := map[int]bool{}
	for _, rv := range reviews {
		m, _ := rv.(map[string]any)
		if m == nil {
			continue
		}
		rr := intOf(m["round"])
		if rr == 0 {
			rr = 1
		}
		if rr == rnd {
			answeredSet[intOf(m["qIndex"])] = true
		}
	}
	complete := total == 0 || len(answeredSet) >= total
	scheduled := false
	days := prev
	efNow := ef

	var policy map[string]any
	if complete {
		sum, cnt := 0.0, 0
		for _, rv := range reviews {
			m, _ := rv.(map[string]any)
			if m == nil {
				continue
			}
			rr := intOf(m["round"])
			if rr == 0 {
				rr = 1
			}
			if rr != rnd {
				continue
			}
			sc := intOf(m["finalScore"])
			if sc == 0 {
				sc = intOf(m["score"])
			}
			if sc >= 1 && sc <= 3 {
				sum += float64(sc)
				cnt++
			}
		}
		avg := 1.0
		if cnt > 0 {
			avg = sum / float64(cnt)
		}
		avgScore := 1
		if avg >= 2.5 {
			avgScore = 3
		} else if avg >= 1.5 {
			avgScore = 2
		}

		algo := str(reviewCfg["algorithm"])
		if algo == "" {
			algo = "fsrs"
		}
		if algo == "fsrs" {
			prevState, _ := rec["fsrs"].(map[string]any)
			if prevState == nil {
				prevState = map[string]any{}
			}
			last := floatOf(prevState["last"])
			elapsed := 0.0
			if last > 0 {
				elapsed = (now - last) / 86400.0
			}
			retention := floatOf(reviewCfg["retention"])
			if retention == 0 {
				retention = 0.9
			}
			maxDays := intOf(reviewCfg["maxInterval"])
			if maxDays == 0 {
				maxDays = 365
			}
			d, fstate, rNow := fsrs.Schedule(prevState, avgScore+1, elapsed, retention, maxDays)
			days = d
			fstate["last"] = now
			rec["fsrs"] = fstate
			if intOf(fstate["lapses"]) >= 4 {
				if _, ok := rec["leech"]; !ok {
					rec["leech"] = map[string]any{"at": now, "lapses": fstate["lapses"]}
				}
			}
			policy = map[string]any{
				"algorithm": "fsrs", "stability": fstate["s"], "difficulty": fstate["d"],
				"retrievability": rNow,
			}
		} else {
			// SM-2 分支暂未移植：明确拒绝，避免静默用错算法
			writeJSON(w, 501, map[string]any{"error": "sm2 not ported yet"})
			return
		}

		policy["days"] = days
		policy["ease"] = efNow
		policy["rubric"] = "v1"
		policy["round"] = rnd
		policy["avg"] = math.Round(avg*100) / 100
		policy["avgScore"] = avgScore
		policy["answers"] = cnt

		rec["ease"] = efNow
		rec["policy"] = policy
		rec["intervalDays"] = days
		rec["nextReviewAt"] = now + float64(days)*86400
		cur := intOf(rec["round"])
		if cur < rnd+1 {
			cur = rnd + 1
		}
		rec["round"] = cur
		for _, rv := range reviews {
			m, _ := rv.(map[string]any)
			if m == nil {
				continue
			}
			rr := intOf(m["round"])
			if rr == 0 {
				rr = 1
			}
			if rr == rnd {
				m["policy"] = map[string]any{"days": days, "ease": efNow}
			}
		}
		scheduled = true
	} else {
		rec["round"] = rnd
		rec["pendingRound"] = map[string]any{"round": rnd, "answered": len(answeredSet), "total": total}
	}

	if err := s.Store.SaveTopic(id, rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}

	out := map[string]any{
		"ok": true, "source": source, "score": score, "round": rnd,
		"scheduled": scheduled, "answered": len(answeredSet), "total": total,
		"reviews": len(reviews), "override": overrode,
	}
	if scheduled {
		out["intervalDays"] = days
		out["nextReviewAt"] = rec["nextReviewAt"]
		out["policy"] = rec["policy"]
	}
	if auto != nil {
		for _, k := range []string{"verdict", "missing", "correction", "covered", "rubric", "elapsed"} {
			out[k] = auto[k]
		}
	}
	writeJSON(w, 200, out)
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

func intOf(v any) int {
	switch n := v.(type) {
	case float64:
		return int(n)
	case int:
		return n
	case int64:
		return int(n)
	case string:
		if f, err := strconv.ParseFloat(strings.TrimSpace(n), 64); err == nil {
			return int(f)
		}
	}
	return 0
}

func floatOf(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	case int64:
		return float64(n)
	case string:
		if f, err := strconv.ParseFloat(strings.TrimSpace(n), 64); err == nil {
			return f
		}
	}
	return 0
}

var _ = store.ErrMissing

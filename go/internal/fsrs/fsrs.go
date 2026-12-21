// Package fsrs 是 fsrs.py 的 Go 平移：FSRS-4.5。
// 公式与默认参数同源，改动时两边一起改，并用 tools/parity.py 对拍。
package fsrs

import "math"

var W = []float64{0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031,
	1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755}

const (
	decay  = -0.5
	factor = 19.0 / 81.0
	sMin   = 0.1
	sMax   = 36500.0
	dMin   = 1.0
	dMax   = 10.0
)

func clamp(x, lo, hi float64) float64 {
	if x < lo {
		return lo
	}
	if x > hi {
		return hi
	}
	return x
}

// Retrievability：距今 elapsed 天、稳定度 s 的卡还记得的概率。
func Retrievability(elapsed, s float64) float64 {
	if s <= 0 {
		return 0
	}
	if elapsed < 0 {
		elapsed = 0
	}
	return math.Pow(1+factor*elapsed/s, decay)
}

// IntervalFor：要保住 retention 的记住概率，间隔应是几天。
func IntervalFor(retention, s float64, maxDays int) int {
	r := retention
	if r > 0.99 {
		r = 0.99
	}
	if r < 0.70 {
		r = 0.70
	}
	days := s / factor * (math.Pow(r, 1/decay) - 1)
	d := int(math.Round(days))
	if d < 1 {
		d = 1
	}
	if maxDays > 0 && d > maxDays {
		d = maxDays
	}
	return d
}

func initState(grade int) (float64, float64) {
	g := grade
	if g < 1 {
		g = 1
	}
	if g > 4 {
		g = 4
	}
	s := clamp(W[g-1], sMin, sMax)
	d := clamp(W[4]-float64(g-3)*W[5], dMin, dMax)
	return s, d
}

// Review：按这次评分更新记忆状态，返回新状态与本次的 retrievability。
// state 用 map 存，字段名跟 Python 一致（s/d/reps/lapses/grade/last）。
func Review(state map[string]any, grade int, elapsed float64) (map[string]any, float64) {
	g := grade
	if g < 1 {
		g = 1
	}
	if g > 4 {
		g = 4
	}
	st := map[string]any{}
	for k, v := range state {
		st[k] = v
	}
	reps := intOf(st["reps"])
	s := floatOf(st["s"])
	d := floatOf(st["d"])

	var s2, d2, r float64
	if reps == 0 || s <= 0 {
		s2, d2 = initState(g)
		r = 1.0
	} else {
		r = Retrievability(elapsed, s)
		if g == 1 {
			s2 = W[11] * math.Pow(d, -W[12]) * (math.Pow(s+1, W[13]) - 1) * math.Exp(W[14]*(1-r))
			st["lapses"] = intOf(st["lapses"]) + 1
		} else {
			hard, easy := 1.0, 1.0
			if g == 2 {
				hard = W[15]
			}
			if g == 4 {
				easy = W[16]
			}
			inc := math.Exp(W[8]) * (11 - d) * math.Pow(s, -W[9]) *
				(math.Exp(W[10]*(1-r)) - 1) * hard * easy
			if inc < 0 {
				inc = 0
			}
			s2 = s * (1 + inc)
		}
		d2 = clamp(W[7]*W[4]+(1-W[7])*(d-W[6]*float64(g-3)), dMin, dMax)
	}
	st["s"] = round3(clamp(s2, sMin, sMax))
	st["d"] = round3(d2)
	st["reps"] = reps + 1
	st["grade"] = g
	return st, round4(r)
}

// Schedule：一次评分 → 下次间隔、新状态、本次回想概率。
func Schedule(state map[string]any, grade int, elapsed, retention float64, maxDays int) (int, map[string]any, float64) {
	st, r := Review(state, grade, elapsed)
	return IntervalFor(retention, floatOf(st["s"]), maxDays), st, r
}

func floatOf(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	case int64:
		return float64(n)
	}
	return 0
}

func intOf(v any) int {
	switch n := v.(type) {
	case float64:
		return int(n)
	case int:
		return n
	case int64:
		return int(n)
	}
	return 0
}

func round3(x float64) float64 { return math.Round(x*1000) / 1000 }
func round4(x float64) float64 { return math.Round(x*10000) / 10000 }

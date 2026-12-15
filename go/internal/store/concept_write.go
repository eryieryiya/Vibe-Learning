package store

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// SaveConcept 原子写一张概念卡。
func (s *Store) SaveConcept(id string, card map[string]any) error {
	if !idPattern.MatchString(id) {
		return ErrBadID
	}
	p := filepath.Join(s.ConceptsDir(), id+".json")
	b, err := json.Marshal(card)
	if err != nil {
		return err
	}
	tmp := p + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err := f.Write(b); err != nil {
		f.Close()
		os.Remove(tmp)
		return err
	}
	f.Sync()
	f.Close()
	return os.Rename(tmp, p)
}

// ConceptStatus 与 Python 的 concept_status_of 一致。
func ConceptStatus(rec map[string]any) map[string]any {
	spec, _ := rec["spec"].(map[string]any)
	steps, _ := spec["steps"].([]any)
	reviews, _ := rec["reviews"].([]any)
	read, total := 0, len(steps)
	for _, st := range steps {
		if m, ok := st.(map[string]any); ok {
			if s, _ := m["detail"].(string); s != "" {
				read++
			}
		}
	}
	last := 0.0
	if len(reviews) > 0 {
		if m, ok := reviews[len(reviews)-1].(map[string]any); ok {
			if at, ok := m["at"].(float64); ok {
				last = at
			}
		}
	}
	nxt, _ := rec["nextReviewAt"].(float64)
	iv, _ := rec["intervalDays"].(float64)
	return map[string]any{
		"read": read, "total": total, "tests": len(reviews),
		"lastTested": last, "nextReviewAt": nxt,
		"mastered": iv > 7 && len(reviews) >= 2,
	}
}

// NewTopicID 生成与 Python 同格式的 id：20261214-214504-4520。
func NewTopicID() string {
	t := timeNow()
	return t.Format("20060102-150405") + "-" + randHex4()
}

func itoa(n int) string { return strconv.Itoa(n) }

var _ = strings.TrimSpace

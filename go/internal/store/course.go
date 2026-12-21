package store

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// CoursesDir 体系（课程）目录，与 Python 的 COURSES_DIR 一致。
func (s *Store) CoursesDir() string { return s.dir("courses") }

// Mastery 判定一个节点学到什么程度，规则照搬 Python 的 node_mastery。
func (s *Store) Mastery(node map[string]any) string {
	tid, _ := node["topicId"].(string)
	if tid == "" {
		return "none"
	}
	rec, err := s.ReadTopic(tid)
	if err != nil {
		return "none"
	}
	revs, _ := rec["reviews"].([]any)
	if len(revs) == 0 {
		return "new"
	}
	last := revs
	if len(last) > 3 {
		last = last[len(last)-3:]
	}
	sum, n := 0.0, 0
	for _, r := range last {
		m, _ := r.(map[string]any)
		if m == nil {
			continue
		}
		v, ok := m["finalScore"].(float64)
		if !ok {
			if i, ok2 := m["finalScore"].(int); ok2 {
				v = float64(i)
			}
		}
		sum += v
		n++
	}
	avg := 0.0
	if n > 0 {
		avg = sum / float64(n)
	}
	if doubts, ok := rec["doubts"].([]any); ok {
		for _, d := range doubts {
			m, _ := d.(map[string]any)
			if m == nil {
				continue
			}
			st, _ := m["status"].(string)
			if st == "open" || st == "investigating" {
				return "learning"
			}
		}
	}
	switch {
	case avg >= 2.5:
		return "mastered"
	case avg >= 1.5:
		return "learning"
	default:
		return "weak"
	}
}

// CourseView 是 /api/course/{id} 的返回体，字段与 Python 的 course_view 对齐。
func (s *Store) CourseView(course map[string]any) map[string]any {
	rawNodes, _ := course["nodes"].([]any)
	nodes := make([]map[string]any, 0, len(rawNodes))
	for _, rn := range rawNodes {
		n, _ := rn.(map[string]any)
		if n == nil {
			continue
		}
		row := make(map[string]any, len(n)+2)
		for k, v := range n {
			row[k] = v
		}
		row["mastery"] = s.Mastery(n)
		if tid, _ := n["topicId"].(string); tid != "" {
			if rec, err := s.ReadTopic(tid); err == nil {
				if g, _ := rec["generating"].(bool); g {
					row["generating"] = true
					row["mastery"] = "none"
				}
			}
		}
		nodes = append(nodes, row)
	}

	learned := 0
	for _, n := range nodes {
		if n["mastery"] != "none" {
			learned++
		}
	}

	var next map[string]any
	for _, n := range nodes {
		if n["mastery"] != "none" {
			continue
		}
		deps, _ := n["deps"].([]any)
		ok := true
		for _, d := range deps {
			did, _ := d.(string)
			for _, other := range nodes {
				if id, _ := other["id"].(string); id == did {
					if other["mastery"] == "none" {
						ok = false
					}
					break
				}
			}
			if !ok {
				break
			}
		}
		if ok {
			next = n
			break
		}
	}

	edges, _ := course["edges"].([]any)
	if edges == nil {
		edges = []any{}
	}
	out := map[string]any{
		"id":      course["id"],
		"title":   course["title"],
		"nodes":   nodes,
		"edges":   edges,
		"learned": learned,
		"total":   len(nodes),
	}
	if v, ok := course["summary"]; ok {
		out["summary"] = v
	}
	if v, ok := course["goal"]; ok {
		out["goal"] = v
	}
	if v, ok := course["createdAt"]; ok {
		out["createdAt"] = v
	}
	if next != nil {
		out["next"] = next
	} else {
		out["next"] = nil
	}
	return out
}

// ReadCourse 读一份体系文件。
func (s *Store) ReadCourse(cid string) (map[string]any, error) {
	if !idPattern.MatchString(cid) {
		return nil, ErrBadID
	}
	p := filepath.Join(s.CoursesDir(), cid+".json")
	var c map[string]any
	if err := readJSON(p, &c); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, ErrMissing
		}
		return nil, err
	}
	return c, nil
}

// CourseItem 是 /api/courses 列表项。
type CourseItem struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	Summary   string  `json:"summary"`
	Learned   int     `json:"learned"`
	Total     int     `json:"total"`
	CreatedAt float64 `json:"createdAt"`
}

// ListCourses 对应 Python 的 list_courses（倒序、坏文件跳过）。
func (s *Store) ListCourses() ([]CourseItem, error) {
	entries, err := os.ReadDir(s.CoursesDir())
	if err != nil {
		return nil, err
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".json") {
			names = append(names, e.Name())
		}
	}
	sort.Sort(sort.Reverse(sort.StringSlice(names)))

	out := make([]CourseItem, 0, len(names))
	for _, name := range names {
		c, err := s.ReadCourse(strings.TrimSuffix(name, ".json"))
		if err != nil {
			continue
		}
		v := s.CourseView(c)
		item := CourseItem{
			ID:      str(c["id"]),
			Title:   str(c["title"]),
			Summary: str(c["summary"]),
			Learned: num(v["learned"]),
			Total:   num(v["total"]),
		}
		if f, ok := c["createdAt"].(float64); ok {
			item.CreatedAt = f
		}
		out = append(out, item)
	}
	return out, nil
}

func str(v any) string { s, _ := v.(string); return s }

func num(v any) int {
	switch n := v.(type) {
	case float64:
		return int(n)
	case int:
		return n
	}
	return 0
}

var _ = json.Marshal // 保留导入，后续写接口要用

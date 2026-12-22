// Package store 负责读写 data/ 下的 JSON。
// 数据布局与 Python 版完全一致，两个实现可以指向同一个目录。
package store

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

var (
	ErrBadID   = errors.New("bad id")
	ErrMissing = errors.New("not found")
	idPattern  = regexp.MustCompile(`^[0-9a-zA-Z\-]{6,40}$`)
)

type Store struct {
	Root string
}

func New(root string) *Store {
	// 全新部署时目录还不存在：先建好，避免列表接口报 “no such file or directory”
	for _, d := range []string{"", "topics", "concepts", "courses", "notes", "trash"} {
		_ = os.MkdirAll(filepath.Join(root, d), 0o755)
	}
	return &Store{Root: root}
}

func nowUnix() int64 { return time.Now().Unix() }

func (s *Store) dir(name string) string { return filepath.Join(s.Root, name) }
func (s *Store) TopicsDir() string      { return s.dir("topics") }
func (s *Store) ConceptsDir() string    { return s.dir("concepts") }

// TopicItem 是 /api/topics 列表里的一项，字段与 Python 版 list_topics 对齐。
type TopicItem struct {
	ID        string   `json:"id"`
	Question  string   `json:"question"`
	Title     string   `json:"title"`
	Steps     int      `json:"steps"`
	Tags      []string `json:"tags"`
	Quality   *string  `json:"quality"`
	Due       bool     `json:"due"`
	Reviews   int      `json:"reviews"`
	CreatedAt float64  `json:"createdAt"`
}

// ConceptItem 对齐 list_concepts。
type ConceptItem struct {
	ID         string          `json:"id"`
	Name       string          `json:"name"`
	OneLine    string          `json:"oneLine"`
	TopicID    string          `json:"topicId"`
	Systems    []string        `json:"systems"`
	Links      json.RawMessage `json:"links"`
	Status     json.RawMessage `json:"status"`
	Generating bool            `json:"generating"`
	Leech      bool            `json:"leech"`
	CreatedAt  float64         `json:"createdAt"`
}

func readJSON(path string, v any) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, v)
}

// ReadTopic 返回原始记录（不做字段裁剪，和 Python 的 /api/topic 一样）。
func (s *Store) ReadTopic(id string) (map[string]any, error) {
	if !idPattern.MatchString(id) {
		return nil, ErrBadID
	}
	p := filepath.Join(s.TopicsDir(), id+".json")
	if _, err := os.Stat(p); err != nil {
		return nil, ErrMissing
	}
	var rec map[string]any
	if err := readJSON(p, &rec); err != nil {
		return nil, err
	}
	return rec, nil
}

// ListTopics 按文件名倒序，与 Python 的 sorted(reverse=True) 一致。
func (s *Store) ListTopics() ([]TopicItem, error) {
	entries, err := os.ReadDir(s.TopicsDir())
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

	out := make([]TopicItem, 0, len(names))
	for _, name := range names {
		var rec struct {
			ID         string   `json:"id"`
			Question   string   `json:"question"`
			Tags       []string `json:"tags"`
			CreatedAt  float64  `json:"createdAt"`
			NextReview float64  `json:"nextReviewAt"`
			Reviews    []any    `json:"reviews"`
			Quality    *struct {
				Status *string `json:"status"`
			} `json:"quality"`
			Spec struct {
				Title string   `json:"title"`
				Tags  []string `json:"tags"`
				Steps []any    `json:"steps"`
			} `json:"spec"`
		}
		if err := readJSON(filepath.Join(s.TopicsDir(), name), &rec); err != nil {
			continue // 坏文件跳过，与 Python 一致
		}
		tags := rec.Tags
		if len(tags) == 0 {
			tags = rec.Spec.Tags
		}
		if tags == nil {
			tags = []string{}
		}
		item := TopicItem{
			ID:        rec.ID,
			Question:  rec.Question,
			Title:     rec.Spec.Title,
			Steps:     len(rec.Spec.Steps),
			Tags:      tags,
			Due:       rec.NextReview <= float64(nowUnix()),
			Reviews:   len(rec.Reviews),
			CreatedAt: rec.CreatedAt,
		}
		if rec.Quality != nil {
			item.Quality = rec.Quality.Status
		}
		if item.ID == "" {
			item.ID = strings.TrimSuffix(name, ".json")
		}
		out = append(out, item)
	}
	return out, nil
}

// ListConcepts 与 Python 的 list_concepts 对齐：
// 话题文件已删的孤儿卡不进列表；额外带上 generating / leech 两个状态位。
func (s *Store) ListConcepts() ([]ConceptItem, error) {
	entries, err := os.ReadDir(s.ConceptsDir())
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

	out := make([]ConceptItem, 0, len(names))
	for _, name := range names {
		var c struct {
			ID         string          `json:"id"`
			Name       string          `json:"name"`
			OneLine    string          `json:"oneLine"`
			TopicID    string          `json:"topicId"`
			Systems    []string        `json:"systems"`
			Links      json.RawMessage `json:"links"`
			Status     json.RawMessage `json:"status"`
			CreatedAt  float64         `json:"createdAt"`
			Generating bool            `json:"generating"`
		}
		if err := readJSON(filepath.Join(s.ConceptsDir(), name), &c); err != nil {
			continue
		}
		leech := false
		if c.TopicID != "" {
			if rec, err := s.ReadTopic(c.TopicID); err == nil {
				if v, ok := rec["leech"].(map[string]any); ok && len(v) > 0 {
					leech = true
				}
			} else {
				continue // 没内容的卡不进地图
			}
		}
		if c.Systems == nil {
			c.Systems = []string{}
		}
		if len(c.Links) == 0 {
			c.Links = json.RawMessage("[]")
		}
		if len(c.Status) == 0 {
			c.Status = json.RawMessage("{}")
		}
		out = append(out, ConceptItem{
			ID: c.ID, Name: c.Name, OneLine: c.OneLine, TopicID: c.TopicID,
			Systems: c.Systems, Links: c.Links, Status: c.Status,
			Generating: c.Generating, Leech: leech, CreatedAt: c.CreatedAt,
		})
	}
	return out, nil
}

// ReadConcept 返回卡片本身，以及它指向的话题（可能为空）。
func (s *Store) ReadConcept(id string) (map[string]any, map[string]any, error) {
	if !idPattern.MatchString(id) {
		return nil, nil, ErrBadID
	}
	var card map[string]any
	if err := readJSON(filepath.Join(s.ConceptsDir(), id+".json"), &card); err != nil {
		if os.IsNotExist(err) {
			return nil, nil, ErrMissing
		}
		return nil, nil, err
	}
	var rec map[string]any
	if tid, _ := card["topicId"].(string); tid != "" {
		if r, err := s.ReadTopic(tid); err == nil {
			rec = r
		}
	}
	return card, rec, nil
}

func (s *Store) CountTopics() int {
	entries, err := os.ReadDir(s.TopicsDir())
	if err != nil {
		return 0
	}
	n := 0
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".json") {
			n++
		}
	}
	return n
}

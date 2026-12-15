package store

import (
	"encoding/json"
	"os"
	"path/filepath"
)

// SaveTopic 原子写回一份话题：先写 .tmp，再 rename。
// 语义与 Python 的 atomic_write_json 一致，格式差异（缩进）不影响读取。
func (s *Store) SaveTopic(id string, rec map[string]any) error {
	if !idPattern.MatchString(id) {
		return ErrBadID
	}
	path := filepath.Join(s.TopicsDir(), id+".json")
	b, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err := f.Write(b); err != nil {
		f.Close()
		os.Remove(tmp)
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		os.Remove(tmp)
		return err
	}
	if err := f.Close(); err != nil {
		os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, path)
}

package store

import (
	_ "embed"
	"encoding/json"
	"os"
	"path/filepath"
)

// settings_defaults.json 是从 Python 的 DEFAULT_SETTINGS 导出的快照。
// 这样两边默认值不会各写一份、慢慢漂移；改了 Python 侧就重新导出一次。
//
//go:embed settings_defaults.json
var defaultsJSON []byte

func (s *Store) SettingsPath() string { return filepath.Join(s.Root, "settings.json") }

// Settings 返回「默认值 + data/settings.json 覆盖」的结果，与 Python 的 load_settings 一致。
func (s *Store) Settings() map[string]any {
	var def map[string]any
	if err := json.Unmarshal(defaultsJSON, &def); err != nil || def == nil {
		def = map[string]any{}
	}
	b, err := os.ReadFile(s.SettingsPath())
	if err != nil {
		return def
	}
	var patch map[string]any
	if err := json.Unmarshal(b, &patch); err != nil {
		return def
	}
	merge(def, patch)
	return def
}

func merge(base, patch map[string]any) {
	for k, v := range patch {
		if sub, ok := v.(map[string]any); ok {
			if cur, ok2 := base[k].(map[string]any); ok2 {
				merge(cur, sub)
				continue
			}
		}
		base[k] = v
	}
}

// Defaults 只返回内置默认值（前端「恢复默认」要用）。
func (s *Store) Defaults() map[string]any {
	var def map[string]any
	if err := json.Unmarshal(defaultsJSON, &def); err != nil || def == nil {
		def = map[string]any{}
	}
	return def
}

// SaveSettings 写回 data/settings.json（缩进 1，与 Python 版一致）。
func (s *Store) SaveSettings(st map[string]any) error {
	b, err := json.MarshalIndent(st, "", " ")
	if err != nil {
		return err
	}
	tmp := s.SettingsPath() + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.SettingsPath())
}

package db

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
)

// 从旧版 JSON 文件导入到 SQLite（只执行一次：users 表为空且文件存在时）。
// 导入后把文件改名为 *.json.migrated，保留原文件以便核对与回滚。

type legacyUser struct {
	ID        string  `json:"id"`
	Email     string  `json:"email"`
	Guest     bool    `json:"guest"`
	Admin     bool    `json:"admin"`
	Disabled  bool    `json:"disabled"`
	CreatedAt float64 `json:"createdAt"`
	Salt      string  `json:"salt"`
	Hash      string  `json:"hash"`
}

type legacySession struct {
	UID     string  `json:"uid"`
	Expires float64 `json:"expires"`
}

type legacyAudit struct {
	At     float64 `json:"at"`
	Admin  string  `json:"admin"`
	Action string  `json:"action"`
	Target string  `json:"target"`
	Detail string  `json:"detail"`
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func (d *DB) importLegacy(root string) error {
	var n int
	if err := d.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&n); err != nil || n > 0 {
		return err
	}
	paths := []string{
		filepath.Join(root, "users.json"),
		filepath.Join(root, "sessions.json"),
		filepath.Join(root, "usage.json"),
		filepath.Join(root, "ipusage.json"),
		filepath.Join(root, "admin-audit.jsonl"),
	}
	anyFile := false
	for _, p := range paths {
		if _, err := os.Stat(p); err == nil {
			anyFile = true
		}
	}
	if !anyFile {
		return nil
	}
	tx, err := d.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// users（同时兼容只有 emails 映射的极老格式：无法还原的跳过）
	if b, err := os.ReadFile(paths[0]); err == nil {
		var doc struct {
			Users map[string]legacyUser `json:"users"`
		}
		if json.Unmarshal(b, &doc) == nil {
			for _, u := range doc.Users {
				if u.ID == "" {
					continue
				}
				if _, err := tx.Exec(`INSERT OR IGNORE INTO users(id,email,guest,admin,disabled,created_at,salt,hash) VALUES(?,?,?,?,?,?,?,?)`,
					u.ID, strings.ToLower(strings.TrimSpace(u.Email)), boolInt(u.Guest), boolInt(u.Admin), boolInt(u.Disabled), u.CreatedAt, u.Salt, u.Hash); err != nil {
					return err
				}
			}
		}
	}

	// sessions
	if b, err := os.ReadFile(paths[1]); err == nil {
		var ss map[string]legacySession
		if json.Unmarshal(b, &ss) == nil {
			for sid, s := range ss {
				if sid == "" || s.UID == "" {
					continue
				}
				var exists int
				if tx.QueryRow(`SELECT COUNT(*) FROM users WHERE id=?`, s.UID).Scan(&exists) != nil || exists == 0 {
					continue // 外键：用户不存在则丢弃孤立会话
				}
				if _, err := tx.Exec(`INSERT OR IGNORE INTO sessions(sid,uid,expires) VALUES(?,?,?)`, sid, s.UID, s.Expires); err != nil {
					return err
				}
			}
		}
	}

	// usage: day -> uid -> count
	if b, err := os.ReadFile(paths[2]); err == nil {
		var usage map[string]map[string]int
		if json.Unmarshal(b, &usage) == nil {
			for day, m := range usage {
				for uid, c := range m {
					if _, err := tx.Exec(`INSERT OR REPLACE INTO usage(day,uid,n) VALUES(?,?,?)`, day, uid, c); err != nil {
						return err
					}
				}
			}
		}
	}

	// ip usage: day -> ip -> {guests, gens}
	if b, err := os.ReadFile(paths[3]); err == nil {
		var ipu map[string]map[string]struct {
			Guests int `json:"guests"`
			Gens   int `json:"gens"`
		}
		if json.Unmarshal(b, &ipu) == nil {
			for day, m := range ipu {
				for ip, v := range m {
					if _, err := tx.Exec(`INSERT OR REPLACE INTO ip_usage(day,ip,guests,gens) VALUES(?,?,?,?)`, day, ip, v.Guests, v.Gens); err != nil {
						return err
					}
				}
			}
		}
	}

	// audit jsonl
	if f, err := os.Open(paths[4]); err == nil {
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 64*1024), 1024*1024)
		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			if line == "" {
				continue
			}
			var a legacyAudit
			if json.Unmarshal([]byte(line), &a) != nil {
				continue
			}
			if _, err := tx.Exec(`INSERT INTO audit(at,admin,action,target,detail) VALUES(?,?,?,?,?)`, a.At, a.Admin, a.Action, a.Target, a.Detail); err != nil {
				_ = f.Close()
				return err
			}
		}
		_ = f.Close()
	}

	if err := tx.Commit(); err != nil {
		return err
	}
	// 改名，避免下次重复导入；失败只影响日志
	for _, p := range paths {
		if _, err := os.Stat(p); err == nil {
			_ = os.Rename(p, p+".migrated")
		}
	}
	return nil
}

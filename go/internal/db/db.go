// Package db：事件库（SQLite，纯 Go 驱动，WAL、版本化迁移）。
// 账号/会话/额度仍在 JSON 文件里，这里存的是行为事件与聚合，供后台看板与运维排查。
package db

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

type DB struct {
	*sql.DB
	Path string
}

const SchemaVersion = 3

// Open 打开（必要时创建）数据库并执行迁移。
func Open(path string) (*DB, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	dsn := "file:" + path + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)"
	sqldb, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	sqldb.SetMaxOpenConns(1)
	d := &DB{DB: sqldb, Path: path}
	if err := d.migrate(); err != nil {
		_ = sqldb.Close()
		return nil, err
	}
	if err := d.importLegacy(filepath.Dir(path)); err != nil {
		// 迁移失败不阻塞启动，但保留 JSON 文件，下一次启动会再试
		_ = err
	}
	return d, nil
}

func (d *DB) migrate() error {
	if _, err := d.Exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
		version INTEGER PRIMARY KEY,
		applied_at INTEGER NOT NULL
	)`); err != nil {
		return err
	}
	var cur int
	if err := d.QueryRow(`SELECT COALESCE(MAX(version), 0) FROM schema_migrations`).Scan(&cur); err != nil {
		return err
	}
	steps := []struct {
		version int
		ddl     string
	}{
		{1, `
CREATE TABLE IF NOT EXISTS events (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	day TEXT NOT NULL,
	uid TEXT NOT NULL,
	kind TEXT NOT NULL,
	topic_id TEXT NOT NULL DEFAULT '',
	meta TEXT NOT NULL DEFAULT '{}',
	created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_day ON events(day);
CREATE INDEX IF NOT EXISTS idx_events_kind_day ON events(kind, day);
CREATE INDEX IF NOT EXISTS idx_events_uid_day ON events(uid, day);
`},
		{2, `
CREATE TABLE IF NOT EXISTS users (
	id TEXT PRIMARY KEY,
	email TEXT NOT NULL DEFAULT '',
	guest INTEGER NOT NULL DEFAULT 0,
	admin INTEGER NOT NULL DEFAULT 0,
	disabled INTEGER NOT NULL DEFAULT 0,
	created_at REAL NOT NULL DEFAULT 0,
	salt TEXT NOT NULL DEFAULT '',
	hash TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email <> '';
CREATE TABLE IF NOT EXISTS sessions (
	sid TEXT PRIMARY KEY,
	uid TEXT NOT NULL,
	expires REAL NOT NULL,
	FOREIGN KEY(uid) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_uid ON sessions(uid);
CREATE TABLE IF NOT EXISTS usage (
	day TEXT NOT NULL,
	uid TEXT NOT NULL,
	n INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY(day, uid)
);
CREATE TABLE IF NOT EXISTS ip_usage (
	day TEXT NOT NULL,
	ip TEXT NOT NULL,
	guests INTEGER NOT NULL DEFAULT 0,
	gens INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY(day, ip)
);
CREATE TABLE IF NOT EXISTS audit (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	at REAL NOT NULL,
	admin TEXT NOT NULL DEFAULT '',
	action TEXT NOT NULL DEFAULT '',
	target TEXT NOT NULL DEFAULT '',
	detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit(at DESC);
`},
		{3, `
ALTER TABLE users ADD COLUMN quota_limit INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS settings (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL DEFAULT '',
	updated_at REAL NOT NULL DEFAULT 0
);
`},
	}
	for _, st := range steps {
		if st.version <= cur {
			continue
		}
		tx, err := d.Begin()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(st.ddl); err != nil {
			_ = tx.Rollback()
			return err
		}
		if _, err := tx.Exec(`INSERT INTO schema_migrations(version, applied_at) VALUES(?, ?)`, st.version, time.Now().Unix()); err != nil {
			_ = tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

// AddEvent 追加一条事件；db 为 nil 时静默跳过（测试或不启用）。
func (d *DB) AddEvent(uid, kind, topicID string, meta map[string]any) {
	if d == nil || kind == "" {
		return
	}
	raw := "{}"
	if meta != nil {
		if b, err := json.Marshal(meta); err == nil {
			raw = string(b)
		}
	}
	now := time.Now()
	_, _ = d.Exec(`INSERT INTO events(day, uid, kind, topic_id, meta, created_at) VALUES(?,?,?,?,?,?)`,
		now.Format("2006-01-02"), uid, kind, topicID, raw, now.Unix())
}

// Summary 给后台看板用的聚合：总量、今日、按类型、按天、库大小、版本。
func (d *DB) Summary(days int) map[string]any {
	if d == nil {
		return map[string]any{"enabled": false}
	}
	if days <= 0 || days > 90 {
		days = 14
	}
	out := map[string]any{"enabled": true, "file": filepath.Base(d.Path), "schemaVersion": SchemaVersion, "days": days}
	if fi, err := os.Stat(d.Path); err == nil {
		out["sizeBytes"] = fi.Size()
	}
	var v string
	_ = d.QueryRow(`SELECT sqlite_version()`).Scan(&v)
	out["sqliteVersion"] = v
	var total int
	_ = d.QueryRow(`SELECT COUNT(*) FROM events`).Scan(&total)
	out["total"] = total
	var todayCount int
	_ = d.QueryRow(`SELECT COUNT(*) FROM events WHERE day = ?`, time.Now().Format("2006-01-02")).Scan(&todayCount)
	out["today"] = todayCount

	byKind := []map[string]any{}
	if rows, err := d.Query(`SELECT kind, COUNT(*) c FROM events GROUP BY kind ORDER BY c DESC LIMIT 20`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var k string
			var c int
			if rows.Scan(&k, &c) == nil {
				byKind = append(byKind, map[string]any{"kind": k, "count": c})
			}
		}
	}
	out["byKind"] = byKind

	start := time.Now().AddDate(0, 0, -days).Format("2006-01-02")
	byDay := []map[string]any{}
	if rows, err := d.Query(`SELECT day, COUNT(*) c FROM events WHERE day >= ? GROUP BY day ORDER BY day`, start); err == nil {
		defer rows.Close()
		for rows.Next() {
			var day string
			var c int
			if rows.Scan(&day, &c) == nil {
				byDay = append(byDay, map[string]any{"day": day, "count": c})
			}
		}
	}
	out["byDay"] = byDay

	var last sql.NullInt64
	_ = d.QueryRow(`SELECT MAX(created_at) FROM events`).Scan(&last)
	if last.Valid {
		out["lastEventAt"] = last.Int64
	} else {
		out["lastEventAt"] = 0
	}
	counts := map[string]int{}
	for _, tb := range []string{"events", "users", "sessions", "usage", "ip_usage", "audit"} {
		var c int
		_ = d.QueryRow("SELECT COUNT(*) FROM " + tb).Scan(&c)
		counts[tb] = c
	}
	out["counts"] = counts
	out["tables"] = []map[string]any{
		{"name": "users", "desc": "账号（游客/注册/管理员）"},
		{"name": "sessions", "desc": "登录会话，外键 → users(id)"},
		{"name": "usage", "desc": "每日生成额度计数"},
		{"name": "ip_usage", "desc": "每日每 IP 创建游客/生成次数"},
		{"name": "audit", "desc": "管理员操作审计"},
		{"name": "events", "desc": "学习行为事件（追加写）"},
		{"name": "schema_migrations", "desc": "迁移版本"},
	}
	return out
}

func (d *DB) Close() {
	if d != nil && d.DB != nil {
		_ = d.DB.Close()
	}
}

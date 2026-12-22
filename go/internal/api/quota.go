package api

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

// 额度配置与预留：默认值来自常量 → 环境变量 → 管理员在后台设置的 settings 表。
// 准入（预留）在请求开始时一次性原子完成：占到位就一定会把这次请求处理完，
// 中途不再做任何额度检查；失败/中断时释放预留的 1 次。

type quotaCfgT struct {
	Guest    int
	User     int
	IPGen    int
	DailyCap int
}

// quotaMu 保护「检查 + 加 1」的原子性（用户额度、IP 生成数、全站日上限一起判定）。
var quotaMu sync.Mutex

func (s *Server) quotaCfg() quotaCfgT {
	d := auxDB(s.baseRoot)
	get := func(key string, def int) int {
		if d != nil {
			var v string
			if err := d.QueryRow(`SELECT value FROM settings WHERE key = ?`, key).Scan(&v); err == nil {
				if n, e := strconv.Atoi(strings.TrimSpace(v)); e == nil && n >= 0 {
					return n
				}
			}
		}
		return def
	}
	envDef := func(name string, def int) int {
		if n, err := strconv.Atoi(strings.TrimSpace(os.Getenv(name))); err == nil && n >= 0 {
			return n
		}
		return def
	}
	return quotaCfgT{
		Guest:    get("quota_guest", envDef("VIBE_LEARNING_GUEST_QUOTA", guestDailyQuota)),
		User:     get("quota_user", envDef("VIBE_LEARNING_USER_QUOTA", userDailyQuota)),
		IPGen:    get("quota_ip_gen", envInt("VIBE_LEARNING_GEN_PER_IP", 10)),
		DailyCap: get("quota_daily_cap", envInt("VIBE_LEARNING_DAILY_CAP", 0)),
	}
}

func (s *Server) setQuotaCfg(cfg quotaCfgT) error {
	d := auxDB(s.baseRoot)
	if d == nil {
		return errors.New("数据库不可用")
	}
	now := float64(time.Now().Unix())
	tx, err := d.Begin()
	if err != nil {
		return err
	}
	pairs := map[string]int{
		"quota_guest": cfg.Guest, "quota_user": cfg.User,
		"quota_ip_gen": cfg.IPGen, "quota_daily_cap": cfg.DailyCap,
	}
	for k, v := range pairs {
		if _, err := tx.Exec(`INSERT INTO settings(key, value, updated_at) VALUES(?,?,?)
			ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, k, strconv.Itoa(v), now); err != nil {
			_ = tx.Rollback()
			return err
		}
	}
	return tx.Commit()
}

// quotaForUser：某个账号的有效每日额度（个人覆盖优先，其次游客/注册默认）。
func (s *Server) quotaForUser(u authUser) int {
	if u.QuotaLimit > 0 {
		return u.QuotaLimit
	}
	cfg := s.quotaCfg()
	if u.Guest {
		return cfg.Guest
	}
	return cfg.User
}

func (s *Server) quotaLimit(uid string) int {
	var guest bool
	override := 0
	if s.auth != nil {
		s.auth.mu.Lock()
		if u := s.auth.users[uid]; u != nil {
			guest = u.Guest
			override = u.QuotaLimit
		}
		s.auth.mu.Unlock()
	}
	if override > 0 {
		return override
	}
	cfg := s.quotaCfg()
	if guest {
		return cfg.Guest
	}
	return cfg.User
}

// reserveQuota：请求准入。成功时立刻占用 1 次额度并返回 release（committed=false 时退款）。
// 已经在处理的请求不会再被额度变化或并发请求打断；并发请求由 quotaMu 串行判定，最后一个名额只会给一个请求。
func (s *Server) reserveQuota(w http.ResponseWriter, r *http.Request) (func(committed bool), bool) {
	if !s.AuthOn {
		return func(bool) {}, true
	}
	uid := s.uidOf(r)
	if uid == "" {
		writeJSON(w, 401, map[string]any{"error": "unauthorized", "message": "请先登录或使用游客试用"})
		return nil, false
	}
	quotaMu.Lock()
	cfg := s.quotaCfg()
	limit := s.quotaLimit(uid)
	used := s.quotaUsed(uid)
	if used >= limit {
		quotaMu.Unlock()
		writeJSON(w, 429, map[string]any{"error": "quota_exceeded", "used": used, "limit": limit,
			"message": fmt.Sprintf("今天的生成次数用完了（%d/%d）。注册后每天 %d 次。", used, limit, cfg.User)})
		return nil, false
	}
	ip := s.clientIP(r)
	if cfg.IPGen > 0 {
		if _, gens := getIPStore(s.baseRoot).get(ip); gens >= cfg.IPGen {
			quotaMu.Unlock()
			writeJSON(w, 429, map[string]any{"error": "ip_limit", "limit": cfg.IPGen,
				"message": "这台设备今天的生成次数用完了，请明天再试或注册账号。"})
			return nil, false
		}
	}
	if cfg.DailyCap > 0 && getUsage(s.baseRoot).todayTotal() >= cfg.DailyCap {
		quotaMu.Unlock()
		writeJSON(w, 429, map[string]any{"error": "global_limit", "limit": cfg.DailyCap,
			"message": "今天全站生成额度已经用完，明天再来。"})
		return nil, false
	}
	getUsage(s.baseRoot).inc(uid)
	getIPStore(s.baseRoot).addGen(ip)
	quotaMu.Unlock()

	var once sync.Once
	return func(committed bool) {
		if committed {
			return
		}
		once.Do(func() {
			quotaMu.Lock()
			defer quotaMu.Unlock()
			getUsage(s.baseRoot).dec(uid)
			getIPStore(s.baseRoot).subGen(ip)
		})
	}, true
}

// ---- 后台额度管理 ----

// adminQuota：GET 当前额度配置 + 今日各账号用量；POST 修改全局默认额度（仅管理员）。
func (s *Server) adminQuota(w http.ResponseWriter, r *http.Request) {
	adminID, ok := s.adminGate(w, r)
	if !ok {
		return
	}
	switch r.Method {
	case http.MethodGet:
		cfg := s.quotaCfg()
		usage := getUsage(s.baseRoot).todayAll()
		rows := []map[string]any{}
		active, total := 0, 0
		for _, u := range s.auth.snapshotUsers() {
			used := usage[u.ID]
			if used > 0 {
				active++
			}
			total += used
			rows = append(rows, map[string]any{
				"id": u.ID, "email": u.Email, "guest": u.Guest, "admin": u.Admin, "disabled": u.Disabled,
				"used": used, "limit": s.quotaForUser(u), "quotaOverride": u.QuotaLimit,
			})
		}
		// 今日用量高的在前
		for i := 1; i < len(rows); i++ {
			for j := i; j > 0 && intOf(rows[j]["used"]) > intOf(rows[j-1]["used"]); j-- {
				rows[j], rows[j-1] = rows[j-1], rows[j]
			}
		}
		writeJSON(w, 200, map[string]any{
			"ok":       true,
			"defaults": map[string]any{"guest": cfg.Guest, "user": cfg.User, "ipGen": cfg.IPGen, "dailyCap": cfg.DailyCap},
			"today":    map[string]any{"total": total, "active": active},
			"users":    rows,
		})
	case http.MethodPost:
		b, ok := s.readBody(w, r)
		if !ok {
			return
		}
		cur := s.quotaCfg()
		next := cur
		if _, has := b["guest"]; has {
			n := intOf(b["guest"])
			if n < 1 || n > 10000 {
				writeJSON(w, 400, map[string]any{"error": "bad_quota", "message": "游客每日额度需在 1–10000 之间"})
				return
			}
			next.Guest = n
		}
		if _, has := b["user"]; has {
			n := intOf(b["user"])
			if n < 1 || n > 10000 {
				writeJSON(w, 400, map[string]any{"error": "bad_quota", "message": "注册用户每日额度需在 1–10000 之间"})
				return
			}
			next.User = n
		}
		if _, has := b["ipGen"]; has {
			n := intOf(b["ipGen"])
			if n < 0 || n > 10000 {
				writeJSON(w, 400, map[string]any{"error": "bad_quota", "message": "每 IP 每日生成数需在 0–10000 之间（0 不限）"})
				return
			}
			next.IPGen = n
		}
		if _, has := b["dailyCap"]; has {
			n := intOf(b["dailyCap"])
			if n < 0 || n > 1000000 {
				writeJSON(w, 400, map[string]any{"error": "bad_quota", "message": "全站每日上限需在 0–1000000 之间（0 不限）"})
				return
			}
			next.DailyCap = n
		}
		if err := s.setQuotaCfg(next); err != nil {
			writeJSON(w, 500, map[string]any{"error": err.Error()})
			return
		}
		s.appendAudit(adminID, "quota.update", "global",
			fmt.Sprintf("guest=%d user=%d ipGen=%d dailyCap=%d", next.Guest, next.User, next.IPGen, next.DailyCap))
		writeJSON(w, 200, map[string]any{"ok": true, "defaults": map[string]any{
			"guest": next.Guest, "user": next.User, "ipGen": next.IPGen, "dailyCap": next.DailyCap}})
	default:
		writeJSON(w, 405, map[string]any{"error": "GET or POST"})
	}
}

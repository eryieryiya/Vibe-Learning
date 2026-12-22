package api

import (
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"vibe-learning/internal/db"
)

// 线上防护：按 IP 限制游客创建与生成次数，以及全站每日生成上限。
// 只在账号模式（VIBE_LEARNING_AUTH=1）下生效；本地模式不受影响。

type ipStore struct {
	mu   sync.Mutex
	root string
	db   *db.DB
}

var ipSingleton = map[string]*ipStore{}

func getIPStore(root string) *ipStore {
	if s, ok := ipSingleton[root]; ok {
		return s
	}
	s := &ipStore{root: root, db: auxDB(root)}
	ipSingleton[root] = s
	return s
}

func (s *ipStore) get(ip string) (guests, gens int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return 0, 0
	}
	_ = s.db.QueryRow(`SELECT guests, gens FROM ip_usage WHERE day = ? AND ip = ?`, todayKey(), ip).Scan(&guests, &gens)
	return guests, gens
}

func (s *ipStore) addGuest(ip string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return
	}
	_, _ = s.db.Exec(`INSERT INTO ip_usage(day, ip, guests, gens) VALUES(?,?,1,0)
		ON CONFLICT(day, ip) DO UPDATE SET guests = guests + 1`, todayKey(), ip)
	_, _ = s.db.Exec(`DELETE FROM ip_usage WHERE day < ?`, time.Now().AddDate(0, 0, -7).Format("2006-01-02"))
}

func (s *ipStore) addGen(ip string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return
	}
	_, _ = s.db.Exec(`INSERT INTO ip_usage(day, ip, guests, gens) VALUES(?,?,0,1)
		ON CONFLICT(day, ip) DO UPDATE SET gens = gens + 1`, todayKey(), ip)
}

// subGen：退款一次 IP 生成计数（请求失败或中断时）。
func (s *ipStore) subGen(ip string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return
	}
	_, _ = s.db.Exec(`UPDATE ip_usage SET gens = gens - 1 WHERE day = ? AND ip = ? AND gens > 0`, todayKey(), ip)
}

func envInt(name string, def int) int {
	v := strings.TrimSpace(os.Getenv(name))
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < 0 {
		return def
	}
	return n
}

// 部署在 Caddy 之后时，RemoteAddr 是本机回环，真实来源在 X-Forwarded-For 里。
func (s *Server) clientIP(r *http.Request) string {
	host := r.RemoteAddr
	if h, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		host = h
	}
	if host == "127.0.0.1" || host == "::1" || host == "localhost" {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			if i := strings.Index(xff, ","); i >= 0 {
				xff = xff[:i]
			}
			if t := strings.TrimSpace(xff); t != "" {
				return t
			}
		}
	}
	return host
}

func (s *Server) dailyCap() int   { return s.quotaCfg().DailyCap }
func (s *Server) guestPerIP() int { return envInt("VIBE_LEARNING_GUEST_PER_IP", 3) }
func (s *Server) genPerIP() int   { return s.quotaCfg().IPGen }

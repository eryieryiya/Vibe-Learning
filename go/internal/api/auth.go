package api

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"vibe-learning/internal/store"
)

// 账号与用量：只在 VIBE_LEARNING_AUTH=1 时生效（线上模式）。
// 关闭时行为与原来完全一致：单个默认用户、数据在 data/ 根目录。

type authUser struct {
	ID        string  `json:"id"`
	Email     string  `json:"email"`
	Salt      string  `json:"salt"`
	Hash      string  `json:"hash"`
	Guest     bool    `json:"guest"`
	Admin     bool    `json:"admin"`
	Disabled  bool    `json:"disabled"`
	CreatedAt float64 `json:"createdAt"`
}

type session struct {
	UID     string  `json:"uid"`
	Expires float64 `json:"expires"`
}

type authStore struct {
	mu       sync.Mutex
	root     string // 基础 data 目录
	users    map[string]*authUser
	emails   map[string]string
	sessions map[string]*session
}

const guestDailyQuota = 3
const userDailyQuota = 20

func newAuthStore(root string) *authStore {
	a := &authStore{root: root, users: map[string]*authUser{}, emails: map[string]string{}, sessions: map[string]*session{}}
	a.load()
	return a
}

func (a *authStore) usersPath() string    { return filepath.Join(a.root, "users.json") }
func (a *authStore) sessionsPath() string { return filepath.Join(a.root, "sessions.json") }

func (a *authStore) load() {
	var d struct {
		Users  map[string]*authUser `json:"users"`
		Emails map[string]string    `json:"emails"`
	}
	if b, err := os.ReadFile(a.usersPath()); err == nil && json.Unmarshal(b, &d) == nil {
		if d.Users != nil {
			a.users = d.Users
		}
		if d.Emails != nil {
			a.emails = d.Emails
		}
	}
	var ss map[string]*session
	if b, err := os.ReadFile(a.sessionsPath()); err == nil && json.Unmarshal(b, &ss) == nil && ss != nil {
		a.sessions = ss
	}
}

func (a *authStore) saveLocked() {
	if err := os.MkdirAll(a.root, 0o755); err != nil {
		return
	}
	b, _ := json.MarshalIndent(map[string]any{"users": a.users, "emails": a.emails}, "", " ")
	tmp := a.usersPath() + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		_ = os.Rename(tmp, a.usersPath())
	}
	b2, _ := json.MarshalIndent(a.sessions, "", " ")
	tmp2 := a.sessionsPath() + ".tmp"
	if os.WriteFile(tmp2, b2, 0o600) == nil {
		_ = os.Rename(tmp2, a.sessionsPath())
	}
}

func randBytes(n int) []byte {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return b
}

func hexRand(n int) string { return hex.EncodeToString(randBytes(n)) }

// pbkdf2SHA256：标准 PBKDF2-HMAC-SHA256（stdlib 没带，手写 30 行）。
func pbkdf2SHA256(password, salt []byte, iter, keyLen int) []byte {
	prf := hmac.New(sha256.New, password)
	hashLen := prf.Size()
	blocks := (keyLen + hashLen - 1) / hashLen
	dk := make([]byte, 0, blocks*hashLen)
	var buf [4]byte
	for block := 1; block <= blocks; block++ {
		prf.Reset()
		prf.Write(salt)
		buf[0], buf[1], buf[2], buf[3] = byte(block>>24), byte(block>>16), byte(block>>8), byte(block)
		prf.Write(buf[:])
		u := prf.Sum(nil)
		t := make([]byte, len(u))
		copy(t, u)
		for i := 1; i < iter; i++ {
			prf.Reset()
			prf.Write(u)
			u = prf.Sum(u[:0])
			for j := range t {
				t[j] ^= u[j]
			}
		}
		dk = append(dk, t...)
	}
	return dk[:keyLen]
}

const pbkdf2Iter = 120000

// hashPassword：PBKDF2-HMAC-SHA256（12 万次），格式 "pbkdf2$迭代$hex"。
func hashPassword(pass, salt string) string {
	dk := pbkdf2SHA256([]byte(pass), []byte(salt), pbkdf2Iter, 32)
	return fmt.Sprintf("pbkdf2$%d$%s", pbkdf2Iter, hex.EncodeToString(dk))
}

// legacyHash：旧版交替密钥的 HMAC 迭代（5000 次），只用于兼容老记录。
func legacyHash(pass, salt string) string {
	mac := hmac.New(sha256.New, []byte(pass))
	mac.Write([]byte(salt))
	u := mac.Sum(nil)
	for i := 0; i < 4999; i++ {
		mac = hmac.New(sha256.New, []byte(salt))
		mac.Write(u)
		u = mac.Sum(nil)
	}
	return hex.EncodeToString(u)
}

// verifyPassword：支持新格式与旧格式，常量时间比较。
func verifyPassword(pass, salt, stored string) bool {
	if strings.HasPrefix(stored, "pbkdf2$") {
		parts := strings.Split(stored, "$")
		if len(parts) == 3 {
			iter, err := strconv.Atoi(parts[1])
			if err == nil && iter > 0 {
				dk := pbkdf2SHA256([]byte(pass), []byte(salt), iter, 32)
				return subtle.ConstantTimeCompare([]byte(hex.EncodeToString(dk)), []byte(parts[2])) == 1
			}
		}
		return false
	}
	if stored == "" {
		return false
	}
	got := legacyHash(pass, salt)
	return subtle.ConstantTimeCompare([]byte(got), []byte(stored)) == 1
}

func normalizeEmail(e string) string { return strings.ToLower(strings.TrimSpace(e)) }

func validEmail(e string) bool {
	if len(e) < 5 || len(e) > 120 || strings.ContainsAny(e, " \t\r\n") {
		return false
	}
	i := strings.Index(e, "@")
	return i > 0 && strings.Contains(e[i+1:], ".") && !strings.HasSuffix(e, ".")
}

func (a *authStore) newSessionLocked(uid string) string {
	sid := hexRand(16)
	a.sessions[sid] = &session{UID: uid, Expires: float64(time.Now().Add(30 * 24 * time.Hour).Unix())}
	return sid
}

func (a *authStore) createGuest() (string, string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	uid := "u" + hexRand(6)
	a.users[uid] = &authUser{ID: uid, Guest: true, CreatedAt: float64(time.Now().Unix())}
	sid := a.newSessionLocked(uid)
	a.saveLocked()
	return uid, sid
}

func (a *authStore) register(email, pass, currentUID string) (string, string, string) {
	e := normalizeEmail(email)
	if !validEmail(e) {
		return "", "", "邮箱格式不对"
	}
	if len(pass) < 6 || len(pass) > 72 {
		return "", "", "口令需要 6–72 位"
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if _, taken := a.emails[e]; taken {
		return "", "", "这个邮箱已经注册过，直接登录即可"
	}
	salt := hexRand(12)
	hash := hashPassword(pass, salt)
	uid := currentUID
	if u, ok := a.users[uid]; ok && u.Guest && u.Email == "" {
		u.Email, u.Salt, u.Hash, u.Guest = e, salt, hash, false
	} else {
		uid = "u" + hexRand(6)
		a.users[uid] = &authUser{ID: uid, Email: e, Salt: salt, Hash: hash, CreatedAt: float64(time.Now().Unix())}
	}
	a.emails[e] = uid
	sid := a.newSessionLocked(uid)
	a.saveLocked()
	return uid, sid, ""
}

func (a *authStore) login(email, pass string) (string, string, string) {
	e := normalizeEmail(email)
	a.mu.Lock()
	defer a.mu.Unlock()
	uid, ok := a.emails[e]
	if !ok {
		return "", "", "邮箱或口令不对"
	}
	u := a.users[uid]
	if u == nil {
		return "", "", "邮箱或口令不对"
	}
	if u.Disabled {
		return "", "", "账号已停用，请联系管理员"
	}
	if !verifyPassword(pass, u.Salt, u.Hash) {
		return "", "", "邮箱或口令不对"
	}
	sid := a.newSessionLocked(uid)
	a.saveLocked()
	return uid, sid, ""
}

func (a *authStore) userBySID(sid string) (uid string, ok bool) {
	if sid == "" {
		return "", false
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	s, ok := a.sessions[sid]
	if !ok || s.Expires < float64(time.Now().Unix()) {
		delete(a.sessions, sid)
		return "", false
	}
	u, exists := a.users[s.UID]
	if !exists || u.Disabled {
		return "", false
	}
	return s.UID, true
}

func (a *authStore) deleteSession(sid string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if _, ok := a.sessions[sid]; ok {
		delete(a.sessions, sid)
		a.saveLocked()
	}
}

func (a *authStore) userInfo(uid string) map[string]any {
	a.mu.Lock()
	defer a.mu.Unlock()
	u := a.users[uid]
	if u == nil {
		return nil
	}
	return map[string]any{"id": u.ID, "email": u.Email, "guest": u.Guest, "admin": u.Admin, "disabled": u.Disabled}
}

func (a *authStore) isGuest(uid string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	u := a.users[uid]
	return u == nil || u.Guest
}

func (a *authStore) isAdmin(uid string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	u := a.users[uid]
	return u != nil && u.Admin && !u.Disabled
}

// BootstrapAdmin：创建或提升管理员（引导首个管理员用，不在公开注册里出现）。
// resetExisting=true 时同时重设该邮箱的口令（CLI -create-admin 用），并踢掉旧会话。
func BootstrapAdmin(root, email, pass string, resetExisting bool) (map[string]any, error) {
	e := normalizeEmail(email)
	if !validEmail(e) {
		return nil, errors.New("邮箱格式不对")
	}
	if len(pass) < 8 || len(pass) > 72 {
		return nil, errors.New("管理员口令需要 8–72 位")
	}
	a := newAuthStore(root)
	a.mu.Lock()
	defer a.mu.Unlock()
	now := float64(time.Now().Unix())
	if uid, ok := a.emails[e]; ok {
		u := a.users[uid]
		if u == nil {
			return nil, errors.New("账号记录损坏")
		}
		u.Admin, u.Disabled, u.Guest = true, false, false
		if resetExisting {
			u.Salt = hexRand(12)
			u.Hash = hashPassword(pass, u.Salt)
			for sid, s := range a.sessions {
				if s.UID == uid {
					delete(a.sessions, sid)
				}
			}
		}
		a.saveLocked()
		return map[string]any{"ok": true, "id": uid, "email": e, "admin": true, "created": false, "passwordReset": resetExisting}, nil
	}
	uid := "u" + hexRand(6)
	salt := hexRand(12)
	a.users[uid] = &authUser{ID: uid, Email: e, Salt: salt, Hash: hashPassword(pass, salt),
		Admin: true, CreatedAt: now}
	a.emails[e] = uid
	a.saveLocked()
	return map[string]any{"ok": true, "id": uid, "email": e, "admin": true, "created": true}, nil
}

// ---- 用量与配额 ----

type usageStore struct {
	mu      sync.Mutex
	root    string
	entries map[string]map[string]int // day -> uid -> count
}

var usageSingleton = map[string]*usageStore{}

func getUsage(root string) *usageStore {
	if u, ok := usageSingleton[root]; ok {
		return u
	}
	u := &usageStore{root: root, entries: map[string]map[string]int{}}
	if b, err := os.ReadFile(filepath.Join(root, "usage.json")); err == nil {
		_ = json.Unmarshal(b, &u.entries)
	}
	usageSingleton[root] = u
	return u
}

func todayKey() string { return time.Now().Format("2006-01-02") }

func (u *usageStore) todayTotal() int {
	u.mu.Lock()
	defer u.mu.Unlock()
	total := 0
	for _, n := range u.entries[todayKey()] {
		total += n
	}
	return total
}

func (u *usageStore) used(uid string) int {
	u.mu.Lock()
	defer u.mu.Unlock()
	if m, ok := u.entries[todayKey()]; ok {
		return m[uid]
	}
	return 0
}

func (u *usageStore) inc(uid string) int {
	u.mu.Lock()
	defer u.mu.Unlock()
	day := todayKey()
	if u.entries[day] == nil {
		u.entries[day] = map[string]int{}
	}
	u.entries[day][uid]++
	// 只留最近 14 天
	for k := range u.entries {
		if k < time.Now().AddDate(0, 0, -14).Format("2006-01-02") {
			delete(u.entries, k)
		}
	}
	b, _ := json.MarshalIndent(u.entries, "", " ")
	tmp := filepath.Join(u.root, "usage.json.tmp")
	if os.WriteFile(tmp, b, 0o600) == nil {
		_ = os.Rename(tmp, filepath.Join(u.root, "usage.json"))
	}
	return u.entries[day][uid]
}

// daily：最近 days 天的生成计数（含活跃用户数）。
func (u *usageStore) daily(days int) []map[string]any {
	u.mu.Lock()
	defer u.mu.Unlock()
	out := make([]map[string]any, 0, days)
	now := time.Now()
	for i := days - 1; i >= 0; i-- {
		day := now.AddDate(0, 0, -i).Format("2006-01-02")
		total, active := 0, 0
		for _, n := range u.entries[day] {
			total += n
			if n > 0 {
				active++
			}
		}
		out = append(out, map[string]any{"day": day, "total": total, "active": active})
	}
	return out
}

// ---- 请求侧 ----

const sidCookie = "vl_sid"

func (s *Server) currentUID(r *http.Request) (string, bool) {
	c, err := r.Cookie(sidCookie)
	if err != nil || c.Value == "" {
		return "", false
	}
	return s.auth.userBySID(c.Value)
}

func setSID(w http.ResponseWriter, sid string) {
	http.SetCookie(w, &http.Cookie{Name: sidCookie, Value: sid, Path: "/", HttpOnly: true,
		SameSite: http.SameSiteLaxMode, MaxAge: 30 * 24 * 3600})
}

func clearSID(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{Name: sidCookie, Value: "", Path: "/", HttpOnly: true,
		SameSite: http.SameSiteLaxMode, MaxAge: -1})
}

func (s *Server) uidOf(r *http.Request) string {
	return strings.TrimSpace(r.Header.Get("X-VL-UID"))
}

func (s *Server) quotaLimit(uid string) int {
	// 测试/部署可临时覆盖：VIBE_LEARNING_GUEST_QUOTA / VIBE_LEARNING_USER_QUOTA
	if s.auth.isGuest(uid) {
		if n, err := strconv.Atoi(os.Getenv("VIBE_LEARNING_GUEST_QUOTA")); err == nil && n >= 0 {
			return n
		}
		return guestDailyQuota
	}
	if n, err := strconv.Atoi(os.Getenv("VIBE_LEARNING_USER_QUOTA")); err == nil && n >= 0 {
		return n
	}
	return userDailyQuota
}

func (s *Server) quotaUsed(uid string) int {
	return getUsage(s.baseRoot).used(uid)
}

// quotaCheck 在生成前调用：线上模式下超限返回 429 并拒绝。
func (s *Server) quotaCheck(w http.ResponseWriter, r *http.Request) bool {
	if !s.AuthOn {
		return true
	}
	uid := s.uidOf(r)
	if uid == "" {
		writeJSON(w, 401, map[string]any{"error": "unauthorized", "message": "请先登录或使用游客试用"})
		return false
	}
	limit := s.quotaLimit(uid)
	used := s.quotaUsed(uid)
	if used >= limit {
		writeJSON(w, 429, map[string]any{"error": "quota_exceeded", "used": used, "limit": limit,
			"message": fmt.Sprintf("今天的生成次数用完了（%d/%d）。注册后每天 %d 次。", used, limit, userDailyQuota)})
		return false
	}
	if g := s.genPerIP(); g > 0 {
		if _, gens := getIPStore(s.baseRoot).get(s.clientIP(r)); gens >= g {
			writeJSON(w, 429, map[string]any{"error": "ip_limit", "limit": g,
				"message": "这台设备今天的生成次数用完了，请明天再试或注册账号。"})
			return false
		}
	}
	if capN := s.dailyCap(); capN > 0 && getUsage(s.baseRoot).todayTotal() >= capN {
		writeJSON(w, 429, map[string]any{"error": "global_limit", "limit": capN,
			"message": "今天全站生成额度已经用完，明天再来。"})
		return false
	}
	return true
}

func (s *Server) quotaNote(r *http.Request) {
	if !s.AuthOn {
		return
	}
	if uid := s.uidOf(r); uid != "" {
		getUsage(s.baseRoot).inc(uid)
		getIPStore(s.baseRoot).addGen(s.clientIP(r))
	}
}

func (s *Server) userStore(uid string) *store.Store {
	root := filepath.Join(s.baseRoot, "u", uid)
	for _, d := range []string{"topics", "concepts", "courses", "notes", "backups", "trash"} {
		_ = os.MkdirAll(filepath.Join(root, d), 0o755)
	}
	return store.New(root)
}

// authHandler 处理 /api/auth/*；auth 关闭时 me 返回 auth:false。
func (s *Server) authHandler(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/api/auth/me":
		if !s.AuthOn {
			writeJSON(w, 200, map[string]any{"auth": false, "user": nil})
			return
		}
		uid, ok := s.currentUID(r)
		if !ok {
			writeJSON(w, 200, map[string]any{"auth": true, "user": nil})
			return
		}
		writeJSON(w, 200, map[string]any{"auth": true, "user": s.auth.userInfo(uid),
			"quota": map[string]any{"used": s.quotaUsed(uid), "limit": s.quotaLimit(uid)}})
		return
	case "/api/auth/guest":
		if !s.AuthOn {
			writeJSON(w, 400, map[string]any{"error": "auth_off", "message": "本地模式不需要登录"})
			return
		}
		if r.Method != http.MethodPost {
			writeJSON(w, 405, map[string]any{"error": "POST only"})
			return
		}
		if lim := s.guestPerIP(); lim > 0 {
			if guests, _ := getIPStore(s.baseRoot).get(s.clientIP(r)); guests >= lim {
				writeJSON(w, 429, map[string]any{"error": "ip_limit", "limit": lim,
					"message": "这台设备今天创建游客的次数用完了，请明天再来或直接注册。"})
				return
			}
		}
		uid, sid := s.auth.createGuest()
		s.seedGuest(uid)
		if s.guestPerIP() > 0 {
			getIPStore(s.baseRoot).addGuest(s.clientIP(r))
		}
		setSID(w, sid)
		writeJSON(w, 200, map[string]any{"ok": true, "user": s.auth.userInfo(uid),
			"quota": map[string]any{"used": 0, "limit": s.quotaLimit(uid)}})
		return
	case "/api/auth/register", "/api/auth/login":
		if !s.AuthOn {
			writeJSON(w, 400, map[string]any{"error": "auth_off", "message": "本地模式不需要登录"})
			return
		}
		if r.Method != http.MethodPost {
			writeJSON(w, 405, map[string]any{"error": "POST only"})
			return
		}
		var body struct {
			Email    string `json:"email"`
			Password string `json:"password"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, 400, map[string]any{"error": "bad json"})
			return
		}
		var uid, sid, errMsg string
		if strings.HasSuffix(r.URL.Path, "/register") {
			cur, _ := s.currentUID(r)
			uid, sid, errMsg = s.auth.register(body.Email, body.Password, cur)
		} else {
			uid, sid, errMsg = s.auth.login(body.Email, body.Password)
		}
		if errMsg != "" {
			writeJSON(w, 400, map[string]any{"ok": false, "error": "auth_failed", "message": errMsg})
			return
		}
		if strings.HasSuffix(r.URL.Path, "/register") {
			s.seedGuest(uid)
		}
		setSID(w, sid)
		writeJSON(w, 200, map[string]any{"ok": true, "user": s.auth.userInfo(uid),
			"quota": map[string]any{"used": s.quotaUsed(uid), "limit": s.quotaLimit(uid)}})
		return
	case "/api/auth/logout":
		if r.Method != http.MethodPost {
			writeJSON(w, 405, map[string]any{"error": "POST only"})
			return
		}
		if c, err := r.Cookie(sidCookie); err == nil {
			s.auth.deleteSession(c.Value)
		}
		clearSID(w)
		writeJSON(w, 200, map[string]any{"ok": true})
		return
	}
	writeJSON(w, 404, map[string]any{"error": "not found"})
}

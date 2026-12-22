package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode"
	"vibe-learning/internal/extract"
)

// 资料导入与出处锚点：
// - /api/sources  上传（粘贴文本 / URL）、列表；/api/sources/<id> 读取与删除
// - 提问时带 sourceIds，生成结果每页可带 anchor {sourceId, quote}，Go 侧按"去空白+全半角归一"做原文子串校验，
//   未通过的标记 verified=false 并写进 warnings；资料进入提示词。

const (
	maxSourceRunes   = 20000
	maxSourcePerQ    = 3
	maxSourceTotal   = 12000 // 进提示词的资料字符预算
	maxSourceForPage = 6000
)

var sourceIDRe = regexp.MustCompile(`^s[0-9a-f]{8,24}$`)

type sourceRec struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	Kind      string  `json:"kind"`
	Text      string  `json:"text"`
	Chars     int     `json:"chars"`
	Hash      string  `json:"sha256"`
	Origin    string  `json:"origin,omitempty"`
	Extractor string  `json:"extractor,omitempty"`
	CreatedAt float64 `json:"createdAt"`
}

type sourceRef struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Kind  string `json:"kind,omitempty"`
	Chars int    `json:"chars,omitempty"`
}

func (s *Server) sourcesDir() string { return filepath.Join(s.Store.Root, "sources") }

func (s *Server) saveSource(rec *sourceRec) error {
	if err := os.MkdirAll(s.sourcesDir(), 0o755); err != nil {
		return err
	}
	b, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	tmp := filepath.Join(s.sourcesDir(), rec.ID+".json.tmp")
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(s.sourcesDir(), rec.ID+".json"))
}

func (s *Server) loadSource(id string) (*sourceRec, error) {
	if !sourceIDRe.MatchString(id) {
		return nil, errors.New("bad source id")
	}
	b, err := os.ReadFile(filepath.Join(s.sourcesDir(), id+".json"))
	if err != nil {
		return nil, err
	}
	var rec sourceRec
	if err := json.Unmarshal(b, &rec); err != nil {
		return nil, err
	}
	return &rec, nil
}

func (s *Server) listSources() []*sourceRec {
	out := []*sourceRec{}
	entries, err := os.ReadDir(s.sourcesDir())
	if err != nil {
		return out
	}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		id := strings.TrimSuffix(e.Name(), ".json")
		if rec, err := s.loadSource(id); err == nil {
			out = append(out, rec)
		}
	}
	// 新的在前
	for i := 1; i < len(out); i++ {
		for j := i; j > 0 && out[j].CreatedAt > out[j-1].CreatedAt; j-- {
			out[j], out[j-1] = out[j-1], out[j]
		}
	}
	return out
}

// ---- URL 抓取（限制：http/https、只读、400KB、拒绝内网地址） ----

func isPrivateHost(host string) bool {
	host = strings.TrimSpace(host)
	if host == "" {
		return true
	}
	if ip := net.ParseIP(host); ip != nil {
		return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified()
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil || len(ips) == 0 {
		return true
	}
	for _, ip := range ips {
		a := ip.IP
		if a.IsLoopback() || a.IsPrivate() || a.IsLinkLocalUnicast() || a.IsLinkLocalMulticast() || a.IsUnspecified() {
			return true
		}
	}
	return false
}

var (
	reDropBlocks = regexp.MustCompile(`(?is)<script.*?</script>|<style.*?</style>|<noscript.*?</noscript>|<!--.*?-->`)
	reBreaks     = regexp.MustCompile(`(?i)<br\s*/?>|</p>|</div>|</li>|</h[1-6]>|</tr>`)
	reTags       = regexp.MustCompile(`<[^>]+>`)
	reSpaces     = regexp.MustCompile(`[ \t\r\f\v]+`)
	reBlank      = regexp.MustCompile(`\n{3,}`)
	reTitle      = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
)

func htmlToText(raw string) string {
	t := reDropBlocks.ReplaceAllString(raw, " ")
	t = reBreaks.ReplaceAllString(t, "\n")
	t = reTags.ReplaceAllString(t, " ")
	t = html.UnescapeString(t)
	t = reSpaces.ReplaceAllString(t, " ")
	lines := strings.Split(t, "\n")
	for i := range lines {
		lines[i] = strings.TrimSpace(lines[i])
	}
	t = strings.Join(lines, "\n")
	t = reBlank.ReplaceAllString(t, "\n\n")
	return strings.TrimSpace(t)
}

func fetchSourceURL(raw string) (title, text string, err error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", "", errors.New("只支持 http/https 链接")
	}
	if isPrivateHost(u.Hostname()) {
		return "", "", errors.New("不允许访问内网或无法解析的地址")
	}
	client := &http.Client{
		Timeout: 15 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 3 {
				return errors.New("重定向次数过多")
			}
			if isPrivateHost(req.URL.Hostname()) {
				return errors.New("重定向到内网地址")
			}
			return nil
		},
	}
	req, err := http.NewRequest("GET", u.String(), nil)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("User-Agent", "Vibe-Learning/1.0 (source importer)")
	resp, err := client.Do(req)
	if err != nil {
		return "", "", fmt.Errorf("抓取失败：%v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", "", fmt.Errorf("抓取失败：HTTP %d", resp.StatusCode)
	}
	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if ct != "" && !strings.Contains(ct, "text/html") && !strings.Contains(ct, "text/plain") && !strings.Contains(ct, "application/xhtml") {
		return "", "", errors.New("只支持 HTML / 纯文本页面")
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, 400*1024))
	if err != nil {
		return "", "", errors.New("读取页面失败")
	}
	rawHTML := string(b)
	if strings.Contains(ct, "text/plain") {
		text = extract.Tidy(rawHTML)
		if len([]rune(text)) < 50 {
			return "", "", errors.New("页面没有可读正文（至少 50 字）")
		}
		return "", text, nil
	}
	art := extract.FromHTML(b)
	title = art.Title
	if title == "" {
		if m := reTitle.FindStringSubmatch(rawHTML); len(m) == 2 {
			title = strings.TrimSpace(html.UnescapeString(reTags.ReplaceAllString(m[1], " ")))
		}
	}
	text = art.Text
	if len([]rune(text)) < 50 {
		return "", "", errors.New("页面没有可读正文（至少 50 字）")
	}
	return title, text, nil
}

// ---- 校验：归一后做原文子串匹配 ----

func normForMatch(s string) string {
	var b strings.Builder
	for _, r := range s {
		if unicode.IsSpace(r) {
			continue
		}
		if r >= 0xFF01 && r <= 0xFF5E {
			r -= 0xFEE0
		}
		switch r {
		case '“', '”', '「', '」', '『', '』':
			r = '"'
		case '‘', '’':
			r = '\''
		case '—', '–':
			r = '-'
		case '…':
			b.WriteString("...")
			continue
		}
		b.WriteRune(unicode.ToLower(r))
	}
	return b.String()
}

func matchQuote(text, quote string) string {
	quote = strings.Trim(quote, " \t\r\n\"'“”‘’「」『』")
	q := normForMatch(quote)
	n := len([]rune(q))
	if n < 6 {
		return "引用太短"
	}
	if n > 80 {
		return "引用过长"
	}
	if !strings.Contains(normForMatch(text), q) {
		return "不是资料中的连续原文"
	}
	return ""
}

// verifyAnchors：逐页检查 anchor，就地写 verified / reason，返回统计与警告。
func verifyAnchors(spec map[string]any, sources []*sourceRec) (map[string]int, []string) {
	stats := map[string]int{"total": 0, "verified": 0, "missing": 0, "invalid": 0}
	warnings := []string{}
	byID := map[string]*sourceRec{}
	for _, src := range sources {
		byID[src.ID] = src
	}
	steps, _ := spec["steps"].([]any)
	for i, st := range steps {
		m, ok := st.(map[string]any)
		if !ok {
			continue
		}
		raw, ok := m["anchor"]
		if !ok || raw == nil {
			stats["missing"]++
			continue
		}
		am, ok := raw.(map[string]any)
		if !ok {
			delete(m, "anchor")
			stats["missing"]++
			continue
		}
		q := strings.TrimSpace(asStr(am["quote"]))
		sid := strings.TrimSpace(asStr(am["sourceId"]))
		stats["total"]++
		src := byID[sid]
		if src == nil {
			// sourceId 缺失或写错时，尝试按原文反查唯一来源
			for _, cand := range sources {
				if matchQuote(cand.Text, q) == "" {
					src = cand
					sid = cand.ID
					break
				}
			}
		}
		if src == nil {
			stats["invalid"]++
			am["verified"] = false
			am["reason"] = "sourceId 不存在"
			warnings = append(warnings, fmt.Sprintf("第 %d 页的出处未通过（sourceId 不存在）", i+1))
			continue
		}
		if reason := matchQuote(src.Text, q); reason != "" {
			stats["invalid"]++
			am["sourceId"] = sid
			am["quote"] = q
			am["verified"] = false
			am["reason"] = reason
			warnings = append(warnings, fmt.Sprintf("第 %d 页的引用未在资料中找到（%s）", i+1, reason))
			continue
		}
		am["sourceId"] = sid
		am["quote"] = q
		am["verified"] = true
		delete(am, "reason")
		stats["verified"]++
	}
	return stats, warnings
}

// collectSources：读入所选资料，拼出提示词补充段落（同时返回引用列表）。
func (s *Server) collectSources(ids []string) ([]*sourceRec, []sourceRef, string) {
	recs := []*sourceRec{}
	refs := []sourceRef{}
	seen := map[string]bool{}
	var body strings.Builder
	used := 0
	for _, id := range ids {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] || len(recs) >= maxSourcePerQ {
			continue
		}
		seen[id] = true
		rec, err := s.loadSource(id)
		if err != nil {
			continue
		}
		text := rec.Text
		if r := []rune(text); len(r) > maxSourceForPage {
			text = string(r[:maxSourceForPage]) + "…（已截断）"
		}
		if used+len([]rune(text)) > maxSourceTotal {
			break
		}
		used += len([]rune(text))
		fmt.Fprintf(&body, "资料 %d（sourceId: %s，标题：%s）：\n<<<\n%s\n>>>\n", len(recs)+1, rec.ID, rec.Title, text)
		recs = append(recs, rec)
		refs = append(refs, sourceRef{ID: rec.ID, Title: rec.Title})
	}
	if len(recs) == 0 {
		return nil, nil, ""
	}
	var out strings.Builder
	out.WriteString("【参考资料】请严格依据下面的资料讲解，不要编造资料里没有的事实；资料没覆盖的部分要明说。每一页 step 必须增加 anchor 字段：{\"sourceId\":\"<资料来源的 sourceId>\",\"quote\":\"<资料中的连续原文，10–40 字，逐字抄写、不省略不改写>\"}；某一页确实找不到可引用原文时不要给 anchor。\n")
	out.WriteString(body.String())
	return recs, refs, out.String()
}

func sourceView(rec *sourceRec) map[string]any {
	return map[string]any{"id": rec.ID, "title": rec.Title, "kind": rec.Kind, "chars": rec.Chars, "origin": rec.Origin,
		"extractor": rec.Extractor, "createdAt": rec.CreatedAt, "preview": clipRunes(rec.Text, 80)}
}

// ---- HTTP handlers ----

func (s *Server) sourcesHandler(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		out := []map[string]any{}
		for _, rec := range s.listSources() {
			out = append(out, sourceView(rec))
		}
		writeJSON(w, 200, map[string]any{"ok": true, "sources": out})
	case http.MethodPost:
		var body struct {
			Title string `json:"title"`
			Text  string `json:"text"`
			URL   string `json:"url"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 512<<10)).Decode(&body); err != nil {
			writeJSON(w, 400, map[string]any{"error": "bad json", "message": "请求格式不对"})
			return
		}
		kind := "text"
		origin := ""
		extractor := "tidy"
		title := strings.TrimSpace(body.Title)
		text := extract.Tidy(body.Text)
		if u := strings.TrimSpace(body.URL); u != "" {
			t, fetched, err := fetchSourceURL(u)
			if err != nil {
				writeJSON(w, 400, map[string]any{"error": "fetch_failed", "message": err.Error()})
				return
			}
			kind = "url"
			origin = u
			extractor = "readability-v2"
			text = fetched
			if title == "" {
				title = t
			}
			if title == "" {
				title = u
			}
		}
		if title == "" {
			title = strings.TrimSpace(firstLine(text))
		}
		if len([]rune(text)) < 50 {
			writeJSON(w, 400, map[string]any{"error": "source_too_short", "message": "资料太短（至少 50 字）"})
			return
		}
		if rn := []rune(text); len(rn) > maxSourceRunes {
			text = string(rn[:maxSourceRunes])
		}
		if len([]rune(title)) > 60 {
			title = clipRunes(title, 60)
		}
		sum := sha256.Sum256([]byte(text))
		rec := &sourceRec{
			ID: "s" + hexRand(5), Title: title, Kind: kind, Text: text, Chars: len([]rune(text)),
			Hash: hex.EncodeToString(sum[:]), Origin: origin, Extractor: extractor, CreatedAt: float64(time.Now().Unix()),
		}
		if err := s.saveSource(rec); err != nil {
			writeJSON(w, 500, map[string]any{"error": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true, "source": sourceView(rec)})
	default:
		writeJSON(w, 405, map[string]any{"error": "GET or POST"})
	}
}

func firstLine(text string) string {
	for _, line := range strings.Split(text, "\n") {
		if t := strings.TrimSpace(line); t != "" {
			return clipRunes(t, 40)
		}
	}
	return ""
}

func (s *Server) sourceItem(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/api/sources/")
	id = strings.TrimSuffix(id, "/")
	rec, err := s.loadSource(id)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "not_found", "message": "资料不存在"})
		return
	}
	switch r.Method {
	case http.MethodGet:
		writeJSON(w, 200, map[string]any{"ok": true, "source": rec})
	case http.MethodDelete:
		if err := os.Remove(filepath.Join(s.sourcesDir(), id+".json")); err != nil {
			writeJSON(w, 500, map[string]any{"error": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true})
	default:
		writeJSON(w, 405, map[string]any{"error": "GET or DELETE"})
	}
}

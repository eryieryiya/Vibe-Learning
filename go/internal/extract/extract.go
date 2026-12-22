// Package extract：从网页、PPTX、PDF 中提取正文，并提供通用文本整理。
package extract

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"fmt"
	"io"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"

	"github.com/ledongthuc/pdf"
	"golang.org/x/net/html"
)

// Article 是网页正文提取结果。
type Article struct {
	Title     string
	Site      string
	Byline    string
	Text      string
	Chars     int
	Extractor string
}

var (
	reNoiseClass = regexp.MustCompile(`(?i)(^|[\s_-])(sidebar|footer|header|nav|navbar|menu|share|social|comment|comments|advert|advertisement|ads?|banner|cookie|popup|modal|recommend|related|breadcrumb|pagination|pager|toolbar|login|signup|subscribe|newsletter|download-app|qrcode)([\s_-]|$)`)
	reSpaces     = regexp.MustCompile(`[ \t\r\f\v\x{00a0}]+`)
	rePageNo     = regexp.MustCompile(`^[\-—\s]*(第\s*)?\d{1,4}(\s*页)?[\-—\s]*$|^-?\s*\d+\s*/\s*\d+\s*-?$`)
	reBoiler     = regexp.MustCompile(`(?i)^(登录|注册|分享|收藏|点赞|评论|返回顶部|上一篇|下一篇|相关阅读|相关推荐|责任编辑|原标题|免责声明|版权声明|扫码|关注我们|更多|阅读全文|展开|收起|广告|点击查看|查看原文|打印|字号)[\s:：·|｜\-]{0,3}.*$|©|版权所有|copyright|all rights reserved`)
)

// Tidy 整理粘贴文本：去页面噪声、合并空白、去重、去页号码与常见模板行。
func Tidy(raw string) string {
	raw = strings.ReplaceAll(raw, "\r\n", "\n")
	raw = strings.ReplaceAll(raw, "\r", "\n")
	lines := strings.Split(raw, "\n")
	out := make([]string, 0, len(lines))
	seen := map[string]bool{}
	for _, ln := range lines {
		s := strings.TrimSpace(reSpaces.ReplaceAllString(ln, " "))
		if s == "" {
			if len(out) > 0 && out[len(out)-1] != "" {
				out = append(out, "")
			}
			continue
		}
		if rePageNo.MatchString(s) || reBoiler.MatchString(s) {
			continue
		}
		if len([]rune(s)) < 4 && !strings.HasSuffix(s, "。") {
			continue
		}
		if seen[s] {
			continue
		}
		seen[s] = true
		out = append(out, s)
	}
	for len(out) > 0 && out[len(out)-1] == "" {
		out = out[:len(out)-1]
	}
	return strings.TrimSpace(strings.Join(out, "\n"))
}

func attrVal(n *html.Node, key string) string {
	for _, a := range n.Attr {
		if a.Key == key {
			return a.Val
		}
	}
	return ""
}

func removeNode(n *html.Node) {
	if n.Parent == nil {
		return
	}
	n.Parent.RemoveChild(n)
}

func nodeText(n *html.Node) string {
	var b strings.Builder
	var walk func(*html.Node)
	walk = func(x *html.Node) {
		if x.Type == html.TextNode {
			b.WriteString(x.Data)
		}
		for c := x.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	walk(n)
	return b.String()
}

func cleanLine(s string) string {
	s = strings.TrimSpace(reSpaces.ReplaceAllString(strings.ReplaceAll(s, "\u3000", " "), " "))
	return s
}

func isNoise(n *html.Node) bool {
	if n.Type != html.ElementNode {
		return false
	}
	switch n.Data {
	case "script", "style", "noscript", "iframe", "svg", "canvas", "form", "button", "input", "select", "textarea", "nav", "header", "footer", "aside":
		return true
	}
	role := strings.ToLower(attrVal(n, "role"))
	if role == "navigation" || role == "complementary" || role == "banner" || role == "contentinfo" || role == "search" {
		return true
	}
	if strings.EqualFold(attrVal(n, "aria-hidden"), "true") {
		return true
	}
	cid := attrVal(n, "class") + " " + attrVal(n, "id")
	if cid != " " && reNoiseClass.MatchString(cid) {
		return true
	}
	return false
}

func stripNoise(n *html.Node) {
	for c := n.FirstChild; c != nil; {
		next := c.NextSibling
		if c.Type == html.ElementNode && isNoise(c) {
			removeNode(c)
		} else {
			stripNoise(c)
		}
		c = next
	}
}

func collectMeta(doc *html.Node) (title, site, byline string) {
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode {
			switch n.Data {
			case "meta":
				key := strings.ToLower(attrVal(n, "property") + " " + attrVal(n, "name"))
				val := cleanLine(attrVal(n, "content"))
				if val == "" {
					break
				}
				switch {
				case strings.Contains(key, "og:title"), strings.Contains(key, "twitter:title"):
					if title == "" {
						title = val
					}
				case strings.Contains(key, "og:site_name"):
					if site == "" {
						site = val
					}
				case strings.Contains(key, "author"):
					if byline == "" {
						byline = val
					}
				}
			}
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	walk(doc)
	docTitle := ""
	findTitle := func() {
		var w func(*html.Node)
		w = func(n *html.Node) {
			if docTitle == "" && n.Type == html.ElementNode && n.Data == "title" {
				docTitle = cleanLine(nodeText(n))
			}
			for c := n.FirstChild; c != nil; c = c.NextSibling {
				w(c)
			}
		}
		w(doc)
	}
	if title == "" {
		findTitle()
		title = docTitle
	}
	return title, site, byline
}

func textScore(n *html.Node) int {
	score := 0
	var walk func(*html.Node)
	walk = func(x *html.Node) {
		if x.Type == html.ElementNode {
			switch x.Data {
			case "p", "li", "blockquote", "pre":
				l := len([]rune(cleanLine(nodeText(x))))
				if l > 20 {
					score += l + 20
				}
			case "h2", "h3":
				score += 10
			}
		}
		for c := x.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	walk(n)
	return score
}

func bestCandidate(doc *html.Node) *html.Node {
	body := doc
	var find func(*html.Node)
	find = func(n *html.Node) {
		if n.Type == html.ElementNode && n.Data == "body" {
			body = n
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			find(c)
		}
	}
	find(doc)
	best := body
	bestScore := -1
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode {
			tag := n.Data
			if tag == "div" || tag == "section" || tag == "article" || tag == "main" || tag == "td" {
				sc := textScore(n)
				role := strings.ToLower(attrVal(n, "role"))
				if tag == "article" || tag == "main" || role == "main" {
					sc += 60
				}
				if sc > bestScore {
					best, bestScore = n, sc
				}
			}
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	walk(body)
	if bestScore < 80 {
		return body
	}
	return best
}

var blockTags = map[string]bool{"p": true, "h1": true, "h2": true, "h3": true, "h4": true, "h5": true, "h6": true,
	"li": true, "blockquote": true, "pre": true, "figcaption": true, "td": true, "dd": true}

func renderBlocks(root *html.Node) string {
	lines := []string{}
	seen := map[string]bool{}
	add := func(s string) {
		s = cleanLine(s)
		if s == "" || rePageNo.MatchString(s) || reBoiler.MatchString(s) {
			return
		}
		if len([]rune(s)) < 4 && !strings.HasSuffix(s, "。") {
			return
		}
		if seen[s] {
			return
		}
		seen[s] = true
		lines = append(lines, s)
	}
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode && blockTags[n.Data] {
			add(nodeText(n))
			return
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	walk(root)
	return strings.Join(lines, "\n")
}

// FromHTML 用轻量 Readability 思路提取正文：去噪声 → 打分选最佳容器 → 按块输出。
func FromHTML(raw []byte) Article {
	doc, err := html.Parse(bytes.NewReader(raw))
	if err != nil {
		return Article{}
	}
	title, site, byline := collectMeta(doc)
	// h1 兜底标题
	if title == "" {
		var walk func(*html.Node)
		walk = func(n *html.Node) {
			if title == "" && n.Type == html.ElementNode && n.Data == "h1" {
				title = cleanLine(nodeText(n))
			}
			for c := n.FirstChild; c != nil; c = c.NextSibling {
				walk(c)
			}
		}
		walk(doc)
	}
	stripNoise(doc)
	cand := bestCandidate(doc)
	text := Tidy(renderBlocks(cand))
	if len([]rune(text)) < 80 {
		// 容器选得太窄时回到 body
		bodyText := Tidy(renderBlocks(doc))
		if len([]rune(bodyText)) > len([]rune(text)) {
			text = bodyText
		}
	}
	return Article{Title: title, Site: site, Byline: byline, Text: text, Chars: len([]rune(text)), Extractor: "readability-v2"}
}

// ---- PPTX ----

type slideRef struct {
	num  int
	path string
}

// FromPPTX 读取 ppt/slides/slideN.xml 里的 <a:t> 文本，按页输出。
func FromPPTX(data []byte) (title, text string, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("pptX 解析失败：%v", r)
		}
	}()
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", "", fmt.Errorf("不是有效的 PPTX 文件")
	}
	slides := []slideRef{}
	for _, f := range zr.File {
		name := f.Name
		if strings.HasPrefix(name, "ppt/slides/slide") && strings.HasSuffix(name, ".xml") {
			numStr := strings.TrimSuffix(strings.TrimPrefix(name, "ppt/slides/slide"), ".xml")
			n, e := strconv.Atoi(numStr)
			if e == nil {
				slides = append(slides, slideRef{num: n, path: name})
			}
		}
		if name == "docProps/core.xml" {
			if rc, e := f.Open(); e == nil {
				b, _ := io.ReadAll(io.LimitReader(rc, 64*1024))
				_ = rc.Close()
				title = xmlTextBetween(string(b), "dc:title")
			}
		}
	}
	if len(slides) == 0 {
		return "", "", fmt.Errorf("PPTX 里没有幻灯片")
	}
	sort.Slice(slides, func(i, j int) bool { return slides[i].num < slides[j].num })
	parts := []string{}
	for _, sl := range slides {
		f := sl
		var file *zip.File
		for _, zf := range zr.File {
			if zf.Name == f.path {
				file = zf
				break
			}
		}
		if file == nil {
			continue
		}
		rc, e := file.Open()
		if e != nil {
			continue
		}
		b, _ := io.ReadAll(io.LimitReader(rc, 4<<20))
		_ = rc.Close()
		paras := []string{}
		dec := xml.NewDecoder(bytes.NewReader(b))
		var cur strings.Builder
		inT := false
		for {
			tok, e := dec.Token()
			if e != nil {
				break
			}
			switch v := tok.(type) {
			case xml.StartElement:
				switch v.Name.Local {
				case "t":
					inT = true
				case "br":
					cur.WriteString("\n")
				}
			case xml.EndElement:
				switch v.Name.Local {
				case "t":
					inT = false
				case "p":
					if s := cleanLine(cur.String()); s != "" {
						paras = append(paras, s)
					}
					cur.Reset()
				}
			case xml.CharData:
				if inT {
					cur.Write(v)
				}
			}
		}
		if s := cleanLine(cur.String()); s != "" {
			paras = append(paras, s)
		}
		if len(paras) > 0 {
			parts = append(parts, fmt.Sprintf("【幻灯片 %d】\n%s", sl.num, strings.Join(paras, "\n")))
		}
	}
	text = Tidy(strings.Join(parts, "\n\n"))
	if len([]rune(text)) == 0 {
		return title, "", fmt.Errorf("PPTX 里没有可提取的文字（可能全是图片）")
	}
	return strings.TrimSpace(title), text, nil
}

func xmlTextBetween(s, tag string) string {
	i := strings.Index(s, "<"+tag+">")
	if i < 0 {
		return ""
	}
	j := strings.Index(s, "</"+tag+">")
	if j < i {
		return ""
	}
	raw := s[i+len(tag)+2 : j]
	var b strings.Builder
	dec := xml.NewDecoder(strings.NewReader("<x>" + raw + "</x>"))
	for {
		tok, err := dec.Token()
		if err != nil {
			break
		}
		if cd, ok := tok.(xml.CharData); ok {
			b.Write(cd)
		}
	}
	return cleanLine(b.String())
}

// ---- PDF ----

// FromPDF 提取 PDF 文本层（扫描件 / 无文本层会返回错误）。
func FromPDF(data []byte) (text string, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("PDF 解析失败：%v", r)
		}
	}()
	r, err := pdf.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", fmt.Errorf("不是有效的 PDF 文件")
	}
	var b strings.Builder
	for i := 1; i <= r.NumPage(); i++ {
		p := r.Page(i)
		if p.V.IsNull() {
			continue
		}
		s, e := p.GetPlainText(nil)
		if e != nil || strings.TrimSpace(s) == "" {
			continue
		}
		b.WriteString(s)
		b.WriteString("\n\n")
	}
	out := strings.TrimSpace(b.String())
	if len([]rune(out)) < 10 {
		return "", fmt.Errorf("PDF 里没有可提取的文字（可能是扫描件，请改用文字或图片导入）")
	}
	return out, nil
}

// HasCJK 判断文本里是否含中日韩字符（用于提示 PDF 中文乱码）。
func HasCJK(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
}

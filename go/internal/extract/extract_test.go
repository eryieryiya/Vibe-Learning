package extract

import (
	"archive/zip"
	"bytes"
	"fmt"
	"strings"
	"testing"
)

const htmlFixture = `<!doctype html><html lang="zh-CN"><head>
<title>站点标题 - 频道</title>
<meta property="og:title" content="天空为什么是蓝色的">
<meta property="og:site_name" content="科普站">
<meta name="author" content="张三">
<style>.x{color:red}</style><script>var a=1;console.log("nav noise")</script>
</head><body>
<header class="site-header"><a href="/">首页</a> <a href="/login">登录</a> <a href="/reg">注册</a></header>
<nav><ul><li>首页</li><li>科技</li><li>生活</li><li>关于我们</li></ul></nav>
<div class="layout">
<main>
<article>
<h1>天空为什么是蓝色的</h1>
<p>太阳发出的白光由多种色光组成，大气分子对短波长的蓝光散射更强。</p>
<p>散射强度与波长的四次方成反比，因此蓝光被散射到各个方向，天空呈蓝色。</p>
<h2>傍晚为什么偏红</h2>
<p>傍晚阳光穿过大气路径更长，蓝光大多被散射掉，剩下红光到达眼睛。</p>
<p>分享到：微博 微信</p>
</article>
</main>
<aside class="sidebar"><h3>相关推荐</h3><ul><li>十种让你惊讶的物理现象</li><li>点击查看详情</li></ul></aside>
</div>
<footer><p>© 2026 科普站 版权所有</p><p>京ICP备00000000号</p></footer>
</body></html>`

func TestFromHTMLReadability(t *testing.T) {
	a := FromHTML([]byte(htmlFixture))
	if a.Title != "天空为什么是蓝色的" {
		t.Fatalf("title=%q", a.Title)
	}
	if a.Site != "科普站" || a.Byline != "张三" {
		t.Fatalf("meta site=%q byline=%q", a.Site, a.Byline)
	}
	want := []string{"散射强度与波长的四次方成反比", "傍晚阳光穿过大气路径更长", "傍晚为什么偏红"}
	for _, w := range want {
		if !strings.Contains(a.Text, w) {
			t.Fatalf("missing %q in:\n%s", w, a.Text)
		}
	}
	for _, bad := range []string{"console.log", "首页", "登录", "注册", "相关推荐", "版权所有", "十种让你惊讶", "分享到"} {
		if strings.Contains(a.Text, bad) {
			t.Fatalf("noise %q leaked:\n%s", bad, a.Text)
		}
	}
	if a.Extractor != "readability-v2" || a.Chars != len([]rune(a.Text)) {
		t.Fatalf("extractor=%q chars=%d", a.Extractor, a.Chars)
	}
}

func TestTidyDedupAndPageNumbers(t *testing.T) {
	in := "第一段正文内容，讲大气散射。\r\n\r\n\r\n- 12 -\r\n第 3 页\r\n第一段正文内容，讲大气散射。\r\n登录后查看更多内容\r\n第二段正文内容，讲红光波长更长。\r\n©2026 某某网 版权所有"
	out := Tidy(in)
	lines := strings.Split(out, "\n")
	clean := []string{}
	for _, l := range lines {
		if l != "" {
			clean = append(clean, l)
		}
	}
	if len(clean) != 2 || clean[0] != "第一段正文内容，讲大气散射。" || clean[1] != "第二段正文内容，讲红光波长更长。" {
		t.Fatalf("unexpected tidy: %q", out)
	}
}

func buildPPTX(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	add := func(name, body string) {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write([]byte(body))
	}
	add("ppt/slides/slide1.xml", `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:txBody>
<a:p><a:r><a:t>第一页标题</a:t></a:r></a:p><a:p><a:r><a:t>蓝光散射更强</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`)
	add("ppt/slides/slide2.xml", `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:txBody>
<a:p><a:r><a:t>第二页要点</a:t></a:r></a:p><a:p><a:r><a:t>傍晚阳光路径更长</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`)
	add("ppt/slides/slide10.xml", `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:txBody>
<a:p><a:r><a:t>第十页补充说明</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`)
	add("docProps/core.xml", `<?xml version="1.0"?><cp:coreProperties xmlns:cp="cp" xmlns:dc="dc"><dc:title>大气散射课件</dc:title></cp:coreProperties>`)
	add("ppt/slides/_rels/slide1.xml.rels", `<Relationships/>`)
	_ = zw.Close()
	return buf.Bytes()
}

func TestFromPPTX(t *testing.T) {
	data := buildPPTX(t)
	title, text, err := FromPPTX(data)
	if err != nil {
		t.Fatal(err)
	}
	if title != "大气散射课件" {
		t.Fatalf("title=%q", title)
	}
	i1 := strings.Index(text, "【幻灯片 1】")
	i2 := strings.Index(text, "【幻灯片 2】")
	i10 := strings.Index(text, "【幻灯片 10】")
	if i1 < 0 || i2 < 0 || i10 < 0 || !(i1 < i2 && i2 < i10) {
		t.Fatalf("slide order wrong:\n%s", text)
	}
	for _, w := range []string{"第一页标题", "蓝光散射更强", "傍晚阳光路径更长", "第十页补充说明"} {
		if !strings.Contains(text, w) {
			t.Fatalf("missing %q in:\n%s", w, text)
		}
	}
	if _, _, err := FromPPTX([]byte("not a zip")); err == nil {
		t.Fatal("expected error for invalid pptx")
	}
}

func buildPDF(lines []string) []byte {
	esc := func(s string) string {
		s = strings.ReplaceAll(s, "\\", "\\\\")
		s = strings.ReplaceAll(s, "(", "\\(")
		s = strings.ReplaceAll(s, ")", "\\)")
		return s
	}
	content := "BT /F1 12 Tf 72 720 Td 16 TL\n"
	for _, l := range lines {
		content += "(" + esc(l) + ") Tj T*\n"
	}
	content += "ET"
	objs := []string{
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
		fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(content), content),
	}
	var b bytes.Buffer
	b.WriteString("%PDF-1.4\n")
	offsets := []int{}
	for i, o := range objs {
		offsets = append(offsets, b.Len())
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", i+1, o)
	}
	xref := b.Len()
	fmt.Fprintf(&b, "xref\n0 %d\n0000000000 65535 f \n", len(objs)+1)
	for _, off := range offsets {
		fmt.Fprintf(&b, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&b, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(objs)+1, xref)
	return b.Bytes()
}

func TestFromPDF(t *testing.T) {
	data := buildPDF([]string{
		"Rayleigh scattering makes the sky blue.",
		"Scattering intensity is inversely proportional to wavelength to the fourth power.",
	})
	text, err := FromPDF(data)
	if err != nil {
		t.Fatal(err)
	}
	for _, w := range []string{"Rayleigh scattering", "inversely proportional"} {
		if !strings.Contains(text, w) {
			t.Fatalf("missing %q in:\n%s", w, text)
		}
	}
	if _, err := FromPDF([]byte("not a pdf")); err == nil {
		t.Fatal("expected error for invalid pdf")
	}
}

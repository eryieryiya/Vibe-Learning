package api

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"vibe-learning/internal/extract"
)

const maxUploadBytes = 8 << 20

// sourceUploadHandler：multipart 上传 PDF / PPTX / 图片（视觉模型 OCR）/ txt / md / html。
func (s *Server) sourceUploadHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, 405, map[string]any{"error": "POST only"})
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxUploadBytes+1<<20)
	if err := r.ParseMultipartForm(maxUploadBytes + 1<<20); err != nil {
		writeJSON(w, 400, map[string]any{"error": "bad_upload", "message": "上传失败：文件过大（≤8MB）或表单格式不对"})
		return
	}
	f, hdr, err := r.FormFile("file")
	if err != nil {
		writeJSON(w, 400, map[string]any{"error": "no_file", "message": "没有收到文件（字段名 file）"})
		return
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxUploadBytes+1))
	if err != nil {
		writeJSON(w, 400, map[string]any{"error": "read_failed", "message": "读取文件失败"})
		return
	}
	if len(data) > maxUploadBytes {
		writeJSON(w, 400, map[string]any{"error": "too_large", "message": "文件过大（≤8MB）"})
		return
	}
	name := filepath.Base(strings.ReplaceAll(hdr.Filename, "\\", "/"))
	ext := strings.ToLower(filepath.Ext(name))
	base := strings.TrimSuffix(name, filepath.Ext(name))

	kind, text, extractor, err := s.extractUpload(ext, data)
	if err != nil {
		writeJSON(w, 400, map[string]any{"error": "extract_failed", "message": err.Error()})
		return
	}
	text = extract.Tidy(text)
	if len([]rune(text)) < 50 {
		writeJSON(w, 400, map[string]any{"error": "source_too_short", "message": "提取到的文字太少（至少 50 字），请检查文件是否为扫描件或图片"})
		return
	}
	title := strings.TrimSpace(r.FormValue("title"))
	if title == "" {
		title = strings.TrimSpace(base)
	}
	if title == "" {
		title = name
	}
	if len([]rune(title)) > 60 {
		title = clipRunes(title, 60)
	}
	if rn := []rune(text); len(rn) > maxSourceRunes {
		text = string(rn[:maxSourceRunes])
	}
	sum := sha256.Sum256([]byte(text))
	rec := &sourceRec{
		ID: "s" + hexRand(5), Title: title, Kind: kind, Text: text, Chars: len([]rune(text)),
		Hash: hex.EncodeToString(sum[:]), Origin: name, Extractor: extractor, CreatedAt: float64(time.Now().Unix()),
	}
	if err := s.saveSource(rec); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "source": sourceView(rec)})
}

func (s *Server) extractUpload(ext string, data []byte) (kind, text, extractor string, err error) {
	switch ext {
	case ".pdf":
		t, e := extract.FromPDF(data)
		return "pdf", t, "pdf", e
	case ".pptx":
		_, t, e := extract.FromPPTX(data)
		return "pptx", t, "pptx", e
	case ".txt", ".md", ".markdown":
		return "text", string(data), "tidy", nil
	case ".html", ".htm":
		art := extract.FromHTML(data)
		return "html", art.Text, "readability-v2", nil
	case ".png", ".jpg", ".jpeg", ".webp":
		mime := map[string]string{".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}[ext]
		t, e := s.ocrImage(data, mime)
		return "image", t, "ocr", e
	default:
		return "", "", "", errUploadExt
	}
}

var errUploadExt = errUpload("不支持的文件类型：只支持 PDF / PPTX / PNG / JPG / WEBP / TXT / MD / HTML")

type errUpload string

func (e errUpload) Error() string { return string(e) }

// ocrImage：调用视觉模型提取图片文字；模型由 VIBE_LEARNING_VISION_MODEL 指定，默认同主模型。
func (s *Server) ocrImage(data []byte, mime string) (string, error) {
	model := strings.TrimSpace(os.Getenv("VIBE_LEARNING_VISION_MODEL"))
	if model == "" {
		model = s.Model
	}
	cl := s.clientWith(model, 150)
	sys := "你是图片文字识别助手。只输出图片中的印刷文字，按阅读顺序分行，保留原标点；不要添加解释，不要包裹代码块，看不清的字用□代替。"
	out, err := cl.CompleteVision(sys, "提取这张图片中的全部文字。", data, mime)
	if err != nil {
		return "", errUpload("图片识别失败：" + err.Error())
	}
	out = strings.TrimSpace(out)
	out = strings.TrimPrefix(out, "```")
	if i := strings.LastIndex(out, "```"); i >= 0 {
		out = out[:i]
	}
	// 去掉可能的首行语言标记
	if nl := strings.IndexByte(out, '\n'); nl > 0 && !strings.ContainsAny(out[:nl], " \t，。；") {
		out = out[nl+1:]
	}
	return strings.TrimSpace(out), nil
}

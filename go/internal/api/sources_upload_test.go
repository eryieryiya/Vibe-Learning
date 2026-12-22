package api

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http/httptest"
	"strings"
	"testing"

	"vibe-learning/internal/store"
)

func uploadReq(t *testing.T, name, body string) *httptest.ResponseRecorder {
	t.Helper()
	dir := t.TempDir()
	s := &Server{Store: store.New(dir), baseRoot: dir}
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, err := mw.CreateFormFile("file", name)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = fw.Write([]byte(body))
	_ = mw.Close()
	req := httptest.NewRequest("POST", "/api/sources/upload", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec := httptest.NewRecorder()
	s.sourceUploadHandler(rec, req)
	_ = s
	return rec
}

func TestSourceUploadTXT(t *testing.T) {
	dir := t.TempDir()
	s := &Server{Store: store.New(dir), baseRoot: dir}
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, _ := mw.CreateFormFile("file", "散射笔记.txt")
	_, _ = fw.Write([]byte(strings.Repeat("天空呈蓝色是因为大气分子对短波长的蓝光散射更强。", 4)))
	_ = mw.Close()
	req := httptest.NewRequest("POST", "/api/sources/upload", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec := httptest.NewRecorder()
	s.sourceUploadHandler(rec, req)
	if rec.Code != 200 {
		t.Fatalf("code=%d body=%s", rec.Code, rec.Body.String())
	}
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	src, _ := out["source"].(map[string]any)
	if src["kind"] != "text" || src["extractor"] != "tidy" || src["origin"] != "散射笔记.txt" || src["title"] != "散射笔记" {
		t.Fatalf("unexpected source: %v", src)
	}
}

func buildUploadPPTX(t *testing.T) string {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, _ := zw.Create("ppt/slides/slide1.xml")
	_, _ = w.Write([]byte(`<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>大气散射课件要点：太阳白光由多种色光组成，天空呈蓝色的原因是散射</a:t></a:r></a:p><a:p><a:r><a:t>蓝光散射强度与波长的四次方成反比，傍晚阳光路径更长所以偏红</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`))
	_ = zw.Close()
	return buf.String()
}

func TestSourceUploadPPTX(t *testing.T) {
	dir := t.TempDir()
	s := &Server{Store: store.New(dir), baseRoot: dir}
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, _ := mw.CreateFormFile("file", "大气散射.pptx")
	_, _ = fw.Write([]byte(buildUploadPPTX(t)))
	_ = mw.Close()
	req := httptest.NewRequest("POST", "/api/sources/upload", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec := httptest.NewRecorder()
	s.sourceUploadHandler(rec, req)
	if rec.Code != 200 {
		t.Fatalf("code=%d body=%s", rec.Code, rec.Body.String())
	}
	list := s.listSources()
	if len(list) != 1 || list[0].Kind != "pptx" || list[0].Extractor != "pptx" {
		t.Fatalf("unexpected list: %+v", list)
	}
	if !strings.Contains(list[0].Text, "蓝光散射强度与波长的四次方成反比") || !strings.Contains(list[0].Text, "【幻灯片 1】") {
		t.Fatalf("text=%q", list[0].Text)
	}
}

func TestSourceUploadUnsupported(t *testing.T) {
	rec := uploadReq(t, "a.bin", "binary")
	if rec.Code != 400 || !strings.Contains(rec.Body.String(), "不支持的文件类型") {
		t.Fatalf("code=%d body=%s", rec.Code, rec.Body.String())
	}
	rec2 := uploadReq(t, "short.txt", "太短")
	if rec2.Code != 400 || !strings.Contains(rec2.Body.String(), "太少") {
		t.Fatalf("code=%d body=%s", rec2.Code, rec2.Body.String())
	}
}

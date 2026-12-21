package api

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// 自学时段、今日会话、日历订阅、举报、数据导入。

type studySlot struct {
	ID      string `json:"id"`
	Weekday int    `json:"weekday"` // 0=周日 .. 6=周六（与 JS getDay 一致）
	Time    string `json:"time"`    // "HH:MM"
	Minutes int    `json:"minutes"`
}

func (s *Server) slotsPath() string { return filepath.Join(s.Store.Root, "slots.json") }

func (s *Server) loadSlots() []studySlot {
	var d struct {
		Slots []studySlot `json:"slots"`
	}
	if b, err := os.ReadFile(s.slotsPath()); err == nil {
		_ = json.Unmarshal(b, &d)
	}
	if d.Slots == nil {
		d.Slots = []studySlot{}
	}
	return d.Slots
}

func normSlots(in []studySlot) ([]studySlot, string) {
	if len(in) > 9 {
		return nil, "每周最多 9 个时段"
	}
	out := make([]studySlot, 0, len(in))
	seen := map[string]bool{}
	for i, sl := range in {
		if sl.Weekday < 0 || sl.Weekday > 6 {
			return nil, "星期取值必须在 0–6"
		}
		parts := strings.Split(strings.TrimSpace(sl.Time), ":")
		if len(parts) != 2 {
			return nil, "时间格式必须是 HH:MM"
		}
		hh, e1 := strconv.Atoi(parts[0])
		mm, e2 := strconv.Atoi(parts[1])
		if e1 != nil || e2 != nil || hh < 0 || hh > 23 || mm < 0 || mm > 59 {
			return nil, "时间格式必须是 HH:MM"
		}
		if sl.Minutes < 10 {
			sl.Minutes = 10
		}
		if sl.Minutes > 120 {
			sl.Minutes = 120
		}
		key := fmt.Sprintf("%d-%02d:%02d", sl.Weekday, hh, mm)
		if seen[key] {
			continue
		}
		seen[key] = true
		sl.Time = fmt.Sprintf("%02d:%02d", hh, mm)
		if strings.TrimSpace(sl.ID) == "" {
			sl.ID = fmt.Sprintf("s%d", i+1)
		}
		sl.ID = clipRunes(sl.ID, 24)
		out = append(out, sl)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Weekday != out[j].Weekday {
			return out[i].Weekday < out[j].Weekday
		}
		return out[i].Time < out[j].Time
	})
	return out, ""
}

func (s *Server) slots(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		writeJSON(w, 200, map[string]any{"slots": s.loadSlots()})
	case http.MethodPost:
		b, ok := s.readBody(w, r)
		if !ok {
			return
		}
		raw, _ := json.Marshal(b["slots"])
		var in []studySlot
		if err := json.Unmarshal(raw, &in); err != nil {
			writeJSON(w, 400, map[string]any{"error": "bad slots"})
			return
		}
		out, errMsg := normSlots(in)
		if errMsg != "" {
			writeJSON(w, 400, map[string]any{"error": errMsg})
			return
		}
		data, _ := json.MarshalIndent(map[string]any{"slots": out}, "", " ")
		if err := os.WriteFile(s.slotsPath(), data, 0o644); err != nil {
			writeJSON(w, 500, map[string]any{"error": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true, "slots": out})
	default:
		writeJSON(w, 405, map[string]any{"error": "GET or POST"})
	}
}

func parseHM(t string) (int, int) {
	parts := strings.Split(strings.TrimSpace(t), ":")
	if len(parts) != 2 {
		return 0, 0
	}
	h, _ := strconv.Atoi(parts[0])
	m, _ := strconv.Atoi(parts[1])
	return h, m
}

func weekdayNames() []string {
	return []string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}
}

// nextSlotAt 计算某时段从现在起最近的一次开始时间。
func nextSlotAt(sl studySlot, now time.Time) time.Time {
	h, m := parseHM(sl.Time)
	cand := time.Date(now.Year(), now.Month(), now.Day(), h, m, 0, 0, now.Location())
	delta := (sl.Weekday - int(now.Weekday()) + 7) % 7
	cand = cand.AddDate(0, 0, delta)
	if !cand.After(now) {
		cand = cand.AddDate(0, 0, 7)
	}
	return cand
}

func (s *Server) today(w http.ResponseWriter, r *http.Request) {
	now := time.Now()
	slots := s.loadSlots()
	wd := int(now.Weekday())
	todaySlots := []studySlot{}
	for _, sl := range slots {
		if sl.Weekday == wd {
			todaySlots = append(todaySlots, sl)
		}
	}
	var next any
	if len(slots) > 0 {
		var best *studySlot
		var at time.Time
		for i := range slots {
			t := nextSlotAt(slots[i], now)
			if best == nil || t.Before(at) {
				best = &slots[i]
				at = t
			}
		}
		if best != nil {
			next = map[string]any{"weekday": best.Weekday, "time": best.Time, "minutes": best.Minutes,
				"inMinutes": int(at.Sub(now).Minutes()), "at": at.Format("2006-01-02T15:04"),
				"label": weekdayNames()[best.Weekday] + " " + best.Time}
		}
	}
	due := s.Store.DueList()
	var newQ any
	items, _ := s.Store.ListTopics()
	sort.Slice(items, func(i, j int) bool { return items[i].CreatedAt > items[j].CreatedAt })
	for _, it := range items {
		rec, err := s.Store.ReadTopic(it.ID)
		if err != nil {
			continue
		}
		spec, _ := rec["spec"].(map[string]any)
		for _, q := range arrOf(spec["nextQuestions"]) {
			if t := strings.TrimSpace(str(q)); t != "" {
				newQ = map[string]any{"topicId": it.ID, "question": t}
				break
			}
		}
		if newQ != nil {
			break
		}
	}
	writeJSON(w, 200, map[string]any{"today": todaySlots, "next": next, "due": due,
		"dueCount": len(due), "newQuestion": newQ})
}

func icsEscape(s string) string {
	s = strings.ReplaceAll(s, "\\", "\\\\")
	s = strings.ReplaceAll(s, ";", "\\;")
	s = strings.ReplaceAll(s, ",", "\\,")
	s = strings.ReplaceAll(s, "\n", "\\n")
	return s
}

func (s *Server) calendarICS(w http.ResponseWriter, r *http.Request) {
	now := time.Now()
	slots := s.loadSlots()
	dayCodes := []string{"SU", "MO", "TU", "WE", "TH", "FR", "SA"}
	var b strings.Builder
	b.WriteString("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Vibe-Learning//Study Slots//ZH\r\nCALSCALE:GREGORIAN\r\n")
	for _, sl := range slots {
		at := nextSlotAt(sl, now)
		h, m := parseHM(sl.Time)
		start := time.Date(at.Year(), at.Month(), at.Day(), h, m, 0, 0, now.Location())
		b.WriteString("BEGIN:VEVENT\r\n")
		b.WriteString("UID:slot-" + icsEscape(sl.ID) + "@vibe-learning\r\n")
		b.WriteString("DTSTAMP:" + now.UTC().Format("20060102T150405Z") + "\r\n")
		b.WriteString("DTSTART:" + start.Format("20060102T150405") + "\r\n")
		b.WriteString("DURATION:PT" + strconv.Itoa(sl.Minutes) + "M\r\n")
		b.WriteString("RRULE:FREQ=WEEKLY;BYDAY=" + dayCodes[sl.Weekday] + "\r\n")
		b.WriteString("SUMMARY:" + icsEscape("Vibe-Learning 学习时段") + "\r\n")
		b.WriteString("DESCRIPTION:" + icsEscape("到期重建 + 一个新问题；时长 "+strconv.Itoa(sl.Minutes)+" 分钟") + "\r\n")
		b.WriteString("END:VEVENT\r\n")
	}
	b.WriteString("END:VCALENDAR\r\n")
	w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Disposition", "inline; filename=\"vibe-learning.ics\"")
	_, _ = w.Write([]byte(b.String()))
}

var reportMu sync.Mutex

// feedback：POST /api/feedback {topicId, page, reason, detail, kind}（内容有误/报错）
func (s *Server) feedback(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, 405, map[string]any{"error": "POST only"})
		return
	}
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	reason := clipRunes(strings.TrimSpace(str(b["reason"])), 200)
	if reason == "" {
		writeJSON(w, 400, map[string]any{"error": "empty reason", "message": "请写一句哪里有问题"})
		return
	}
	rec := map[string]any{
		"at":      float64(time.Now().Unix()),
		"uid":     s.uidOf(r),
		"kind":    clipRunes(str(b["kind"]), 20),
		"topicId": clipRunes(str(b["topicId"]), 60),
		"page":    b["page"],
		"reason":  reason,
		"detail":  clipRunes(str(b["detail"]), 600),
	}
	line, _ := json.Marshal(rec)
	reportMu.Lock()
	f, err := os.OpenFile(filepath.Join(s.baseRoot, "reports.jsonl"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err == nil {
		_, _ = f.Write(append(line, '\n'))
		_ = f.Close()
	}
	reportMu.Unlock()
	writeJSON(w, 200, map[string]any{"ok": true})
}

// importData：POST /api/import {zipBase64}
// 接受本项目导出的备份 zip（topics/ concepts/ courses/ notes/ 前缀），导入当前用户数据目录。
func (s *Server) importData(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, 405, map[string]any{"error": "POST only"})
		return
	}
	b, ok := s.readBody(w, r)
	if !ok {
		return
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(str(b["zipBase64"])))
	if err != nil || len(raw) == 0 {
		writeJSON(w, 400, map[string]any{"error": "bad zip data", "message": "zip 内容无法解析"})
		return
	}
	if len(raw) > 40*1024*1024 {
		writeJSON(w, 400, map[string]any{"error": "too large", "message": "压缩包超过 40MB"})
		return
	}
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		writeJSON(w, 400, map[string]any{"error": "bad zip", "message": "不是合法的 zip 文件"})
		return
	}
	counts := map[string]int{"topics": 0, "concepts": 0, "courses": 0, "notes": 0}
	allowed := map[string]bool{"topics": true, "concepts": true, "courses": true, "notes": true}
	var total int64
	for _, f := range zr.File {
		if f.FileInfo().IsDir() {
			continue
		}
		name := strings.ReplaceAll(f.Name, "\\", "/")
		name = strings.TrimPrefix(name, "./")
		clean := path.Clean(name)
		if clean == "." || strings.HasPrefix(clean, "../") || strings.HasPrefix(clean, "/") || strings.Contains(clean, "../") {
			continue
		}
		seg := strings.SplitN(clean, "/", 2)
		if len(seg) != 2 || !allowed[seg[0]] {
			continue
		}
		if strings.HasSuffix(clean, ".zip") || strings.Contains(seg[1], "..") {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			continue
		}
		buf := new(bytes.Buffer)
		n, _ := buf.ReadFrom(rc)
		_ = rc.Close()
		total += n
		if total > 80*1024*1024 {
			writeJSON(w, 400, map[string]any{"error": "too large", "message": "解压后超过 80MB，已中止"})
			return
		}
		dst := filepath.Join(s.Store.Root, filepath.FromSlash(clean))
		_ = os.MkdirAll(filepath.Dir(dst), 0o755)
		if err := os.WriteFile(dst, buf.Bytes(), 0o644); err != nil {
			continue
		}
		counts[seg[0]]++
	}
	writeJSON(w, 200, map[string]any{"ok": true, "imported": counts})
}

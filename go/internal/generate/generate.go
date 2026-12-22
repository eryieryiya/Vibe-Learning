// Package generate 是生成链路的 Go 版：拼提示词 → 调模型 → 解析 → 校验 → 重试一次。
package generate

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"strings"

	"vibe-learning/internal/llm"
	"vibe-learning/internal/spec"
)

//go:embed prompts.json
var promptsJSON []byte

var systemPrompt, nodeSys, rewriteSys string
var outlineSys, pageSys string
var gradeSys, followupSys, courseSys, clarifySys, doubtResolver, criticSys, reviseSys, styleFixSys, lectureSys string

func init() {
	var d struct {
		System        string `json:"system"`
		NodeSys       string `json:"node_sys"`
		RewriteSys    string `json:"rewrite_sys"`
		GradeSys      string `json:"grade_sys"`
		FollowupSys   string `json:"followup_sys"`
		CourseSys     string `json:"course_sys"`
		ClarifySys    string `json:"clarify_sys"`
		DoubtResolver string `json:"doubt_resolver"`
		CriticSys     string `json:"critic_sys"`
		ReviseSys     string `json:"revise_sys"`
		StyleFixSys   string `json:"style_fix_sys"`
		LectureSys    string `json:"lecture_sys"`
		OutlineSys    string `json:"outline_sys"`
		PageSys       string `json:"page_sys"`
	}
	if json.Unmarshal(promptsJSON, &d) == nil {
		systemPrompt, nodeSys, rewriteSys = d.System, d.NodeSys, d.RewriteSys
		gradeSys, followupSys, courseSys = d.GradeSys, d.FollowupSys, d.CourseSys
		clarifySys, doubtResolver, criticSys, reviseSys = d.ClarifySys, d.DoubtResolver, d.CriticSys, d.ReviseSys
		styleFixSys = d.StyleFixSys
		lectureSys = d.LectureSys
		outlineSys, pageSys = d.OutlineSys, d.PageSys
	}
}

// 各专用提示词与 Python 同源，不要在此改写。
func GradeSystem() string         { return gradeSys }
func FollowupSystem() string      { return followupSys }
func CourseSystem() string        { return courseSys }
func ClarifySystem() string       { return clarifySys }
func DoubtResolverSystem() string { return doubtResolver }
func CriticSystem() string        { return criticSys }
func ReviseSystem() string        { return reviseSys }
func StyleFixSystem() string      { return styleFixSys }
func LectureSystem() string       { return lectureSys }
func OutlineSystem() string       { return outlineSys }
func PageSystem() string          { return pageSys }

// NodeSystem / RewriteSystem 给节点注释与改写用，原文同 Python。
func NodeSystem() string    { return nodeSys }
func RewriteSystem() string { return rewriteSys }

// PageHint 对应 Python 的 page_hint()：设置里钉死页数时追加一句硬约束。
func PageHint(pages any) string {
	if pages == nil {
		return ""
	}
	var n int
	switch v := pages.(type) {
	case float64:
		n = int(v)
	case int:
		n = v
	case string:
		if v == "" || v == "auto" {
			return ""
		}
		if _, err := fmt.Sscanf(v, "%d", &n); err != nil {
			return ""
		}
	default:
		return ""
	}
	if n < 2 || n > 6 {
		return ""
	}
	return fmt.Sprintf("\n\n【本次硬性要求】正好输出 %d 页，steps 数组长度必须是 %d。"+
		"其余内容（节点、连线、要点、自测）照常，不要因为页数变化而删减讲解深度。", n, n)
}

// System 返回带页数约束的完整系统提示词。生成结果额外要求顶层 nextQuestions（前沿问题）。
func System(pages any) string {
	return systemPrompt + PageHint(pages) +
		"\n\n【额外字段】在 JSON 顶层再加 nextQuestions：1–3 个字符串，是学完这篇后最自然的下一步问题（每条 ≤ 30 字、用问句、挂在本文已有概念上），不要写“我想知道更多”这类空话。"
}

// Result 是一次生成的结果。
type Result struct {
	Spec     map[string]any
	Warnings []string
	Attempts int
}

// Run：生成 → 解析 → 校验；硬失败时把错误告诉模型重试一次（与 ask_model 一致）。
func Run(client *llm.Client, question string, pages any) (*Result, error) {
	return RunWithExtra(client, question, pages, "")
}

// RunWithExtra：在问题后追加学习者背景（已知概念、卡点），其余流程同 Run。
func RunWithExtra(client *llm.Client, question string, pages any, extra string) (*Result, error) {
	ask := question
	if e := strings.TrimSpace(extra); e != "" {
		ask = question + "\n\n" + e
	}
	raw, err := client.Complete(System(pages), ask)
	if err != nil {
		return nil, err
	}
	if sp, err := parseAndValidate(raw); err == nil {
		return &Result{Spec: sp.spec, Warnings: sp.warn, Attempts: 1}, nil
	} else {
		note := fmt.Sprintf("你上一次的输出无法被程序使用（%s）。请重新只输出一个合法 JSON 对象，"+
			"放在 ```json 代码块里，不要任何解释文字。节点 3-8 个，每页 focus 非空。", trim(err.Error(), 160))
		raw2, err2 := client.Complete(System(pages), question+"\n\n"+note)
		if err2 != nil {
			return nil, err2
		}
		sp, err3 := parseAndValidate(raw2)
		if err3 != nil {
			return nil, err3
		}
		return &Result{Spec: sp.spec, Warnings: sp.warn, Attempts: 2}, nil
	}
}

type parsed struct {
	spec map[string]any
	warn []string
}

func parseAndValidate(raw string) (*parsed, error) {
	obj, err := spec.ExtractJSON(raw)
	if err != nil {
		return nil, err
	}
	sp, warn, err := spec.Validate(obj)
	if err != nil {
		return nil, err
	}
	return &parsed{spec: sp, warn: warn}, nil
}

func trim(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n])
}

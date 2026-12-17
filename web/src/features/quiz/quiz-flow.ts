import { apiErrorMessage, isApiError } from "@/lib/api/client";
import type { ApiErrorKind, QuizItem, RecallEntry, TopicRecord } from "@/types/common";
import type { ReviewSubmitOkResponse, ReviewSubmitResponse } from "@/types/quiz";

/**
 * 自测流程的纯逻辑：空白判定、提交结果归类、失败分类、日期文案与流程 reducer。
 * 这里不碰 DOM、不发请求；组件只负责把异步结果派发进来。
 *
 * 与旧 js/quiz.js 的对应关系：
 * - shouldAskRecall / submitAnswer / offerSelfScore / sendSelfScore / nextQuestion / setSchedule
 *   的判断都收在这里，组件只做渲染与发请求。
 */

// ---------- 作答与提交 ----------

/** 只含空白字符的作答算空白 */
export function isBlankAnswer(answer: string): boolean {
  return answer.trim() === "";
}

export type SubmitPlan = { kind: "blank"; score: 0 } | { kind: "grade" };

/**
 * 提交计划：
 * - 空白答案：本地直接判 0 分，界面不进入「模型正在判分」的等待态；
 * - 非空答案：交给模型对照参考答案判分。
 *
 * 两种情况都要把作答发给 /api/review 落库（本轮答完才排期），
 * 后端对空白答案走规则分支（grade.go：score 0、model "rule"），同样不调模型。
 */
export function planSubmission(answer: string): SubmitPlan {
  return isBlankAnswer(answer) ? { kind: "blank", score: 0 } : { kind: "grade" };
}

/** 一道题提交后的结果 */
export type Outcome =
  /** 空白：本地已判 0 分，正在把作答落库 */
  | { kind: "blank" }
  /** 模型判分成功 */
  | { kind: "graded"; result: ReviewSubmitOkResponse }
  /** 模型没给出可用结果，退到自评三按钮 */
  | { kind: "self-only"; title: string; detail: string }
  /** 网络失败等：作答没提交上，只能重试 */
  | { kind: "failed"; title: string; detail: string };

export interface Failure {
  kind: ApiErrorKind | "unknown";
  title: string;
  detail: string;
}

const SM2_HINT = "复习间隔算法 sm2 还没移植，到「设置」里把算法改回 fsrs 再试。";

/** 任意异常 → 可展示的失败原因；模型不可用与网络失败在这里就分开 */
export function describeFailure(error: unknown): Failure {
  if (isApiError(error)) {
    switch (error.kind) {
      case "upstream_unavailable":
        return { kind: error.kind, title: "模型没给出可用结果", detail: error.message };
      case "network":
        return { kind: error.kind, title: "网络失败", detail: error.message };
      case "parse":
        return { kind: error.kind, title: "服务返回的内容读不懂", detail: error.message };
      case "http":
        return {
          kind: error.kind,
          title: "请求没有成功",
          detail: error.code === "sm2 not ported yet" ? SM2_HINT : error.message,
        };
    }
  }
  return { kind: "unknown", title: "出了点问题", detail: apiErrorMessage(error) };
}

/** 模型没给出可用结果（可以退到自评）；网络失败、HTTP 业务错误不算 */
export function isModelUnavailable(error: unknown): boolean {
  return isApiError(error) && error.kind === "upstream_unavailable";
}

export type ReviewClassification =
  | { kind: "graded"; result: ReviewSubmitOkResponse }
  | { kind: "self-only"; title: string; detail: string };

/** /api/review 的 200 响应：ok:true 是判分结果，ok:false 是「自动评分不可用，请自评」 */
export function classifyReviewResponse(response: ReviewSubmitResponse): ReviewClassification {
  if (response.ok) return { kind: "graded", result: response };
  return {
    kind: "self-only",
    title: "模型没给出可用结果",
    detail: response.message || "自动评分不可用",
  };
}

/** 自评三按钮（与旧 offerSelfScore 的文案一致） */
export const SELF_SCORES = [
  { score: 1, label: "没想起来" },
  { score: 2, label: "有卡顿" },
  { score: 3, label: "顺畅" },
] as const;

// ---------- 评分结果 ----------

export interface GradeView {
  score: number;
  verdict: string;
  missing: string[];
  correction: string;
  /** 排期提示：本轮答完已排 / 还差几题 */
  note: string | null;
}

/** 空白答案的本地判分（与后端规则分支一致：0 分、空白、没有作答） */
export const BLANK_GRADE: GradeView = {
  score: 0,
  verdict: "空白",
  missing: [],
  correction: "没有作答",
  note: null,
};

export function gradeViewFromResult(result: ReviewSubmitOkResponse): GradeView {
  return {
    score: result.score,
    verdict: typeof result.verdict === "string" ? result.verdict : "",
    missing: Array.isArray(result.missing)
      ? result.missing.filter((item): item is string => typeof item === "string" && item !== "")
      : [],
    correction: typeof result.correction === "string" ? result.correction : "",
    note: scheduleNote(result),
  };
}

/** 与旧 submitAnswer 里的两行提示同义 */
export function scheduleNote(result: ReviewSubmitOkResponse): string | null {
  if (result.intervalDays) return `本轮答完，下次 ${result.intervalDays} 天后复盘`;
  if (result.total && result.answered != null && result.answered < result.total) {
    return `本轮 ${result.answered}/${result.total} 题，答完统一排期`;
  }
  return null;
}

/** 分数配色：0-1 薄弱红 / 2 巩固黄 / 3 掌握绿 */
export function scoreToneClass(score: number): string {
  if (score >= 3) return "text-mastery-mastered";
  if (score === 2) return "text-mastery-learning";
  return "text-mastery-weak";
}

/** 自测低分记成疑点时的文案（后端会截到 200 字） */
export function doubtTextFor(question: string, view: GradeView): string {
  const missing = view.missing.length > 0 ? `（漏了：${view.missing.join("；")}）` : "";
  return `自测低分：${question}${missing}`;
}

// ---------- 日期文案 ----------

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 秒级时间戳 → "2026-12-20 09:00"（不依赖运行环境的 locale） */
export function formatDateTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return "—";
  const date = new Date(ts * 1000);
  return `${dayKey(date)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 距离现在还有几天（按天向上取整）；已过期返回 ≤ 0 */
export function daysUntil(ts: number, now: number = Date.now() / 1000): number {
  return Math.ceil((ts - now) / 86400);
}

/** 与旧 fmtNext 同义：未排 / 今天该复习 / 明天复习 / N 天后复习 */
export function fmtNextReview(ts: number | null | undefined, now: number = Date.now() / 1000): string {
  if (!ts) return "未排";
  const days = daysUntil(ts, now);
  if (days <= 0) return "今天该复习";
  if (days === 1) return "明天复习";
  return `${days} 天后复习`;
}

/** 改期成功后的口径：已到期 / 明天 / N 天后 */
export function describeInterval(ts: number, now: number = Date.now() / 1000): string {
  const days = daysUntil(ts, now);
  if (days <= 0) return "已到期，会立刻出现在复习列表";
  if (days === 1) return "明天";
  return `${days} 天后`;
}

// ---------- 自由回忆 ----------

/**
 * 今天是否已经回忆过。
 * 旧实现拿 UTC 日期串去比服务端的本地时间串（atText），东八区凌晨会误判成「没回忆过」；
 * 这里优先按 at 时间戳的本地日期判断，没有 at 才退回 atText。
 */
export function hasRecallToday(
  recalls: readonly RecallEntry[] | undefined,
  now: Date = new Date(),
): boolean {
  if (!recalls || recalls.length === 0) return false;
  const today = dayKey(now);
  return recalls.some((entry) => {
    if (typeof entry.at === "number" && entry.at > 0) {
      return dayKey(new Date(entry.at * 1000)) === today;
    }
    return typeof entry.atText === "string" && entry.atText.slice(0, 10) === today;
  });
}

// ---------- 流程 reducer ----------

export type QuizStep = "loading" | "load-failed" | "empty" | "recall" | "question" | "summary";
export type QuestionStage = "answering" | "submitting" | "reviewed";
/** 进行中的请求：模型判分 / 空白作答落库 / 自评落库 */
export type Submitting = "grading" | "recording" | "self";

export interface QuizState {
  step: QuizStep;
  topic: TopicRecord | null;
  loadFailure: Failure | null;
  recallText: string;
  recallSaving: boolean;
  recallFailure: Failure | null;
  index: number;
  answer: string;
  stage: QuestionStage;
  submitting: Submitting | null;
  outcome: Outcome | null;
  showSelf: boolean;
  /** 自评落库失败时的原因（按钮留着，再点一次就是重试） */
  questionFailure: Failure | null;
  summaryLoading: boolean;
  summaryFailure: Failure | null;
}

export const initialQuizState: QuizState = {
  step: "loading",
  topic: null,
  loadFailure: null,
  recallText: "",
  recallSaving: false,
  recallFailure: null,
  index: 0,
  answer: "",
  stage: "answering",
  submitting: null,
  outcome: null,
  showSelf: false,
  questionFailure: null,
  summaryLoading: false,
  summaryFailure: null,
};

export type QuizAction =
  | { type: "reset" }
  | { type: "load-start" }
  | { type: "load-ok"; topic: TopicRecord; askRecall: boolean }
  | { type: "load-fail"; failure: Failure }
  | { type: "recall-change"; text: string }
  | { type: "recall-skip" }
  | { type: "recall-save-start" }
  | { type: "recall-save-ok" }
  | { type: "recall-save-fail"; failure: Failure }
  | { type: "answer-change"; answer: string }
  | { type: "submit-start"; blank: boolean }
  | { type: "submit-ok"; result: ReviewSubmitOkResponse }
  | { type: "submit-self-only"; title: string; detail: string }
  | { type: "submit-fail"; failure: Failure }
  | { type: "open-self" }
  | { type: "self-start" }
  | { type: "self-ok" }
  | { type: "self-fail"; failure: Failure }
  | { type: "next" }
  | { type: "summary-retry" }
  | { type: "summary-ok"; topic: TopicRecord }
  | { type: "summary-fail"; failure: Failure }
  | { type: "schedule-ok"; nextReviewAt: number; intervalDays: number };

export function quizOf(topic: TopicRecord | null): QuizItem[] {
  const quiz = topic?.spec?.quiz;
  return Array.isArray(quiz) ? quiz : [];
}

function advance(state: QuizState): QuizState {
  const total = quizOf(state.topic).length;
  const nextIndex = state.index + 1;
  if (nextIndex < total) {
    return {
      ...state,
      index: nextIndex,
      answer: "",
      stage: "answering",
      submitting: null,
      outcome: null,
      showSelf: false,
      questionFailure: null,
    };
  }
  return {
    ...state,
    step: "summary",
    submitting: null,
    showSelf: false,
    questionFailure: null,
    summaryLoading: true,
    summaryFailure: null,
  };
}

export function quizReducer(state: QuizState, action: QuizAction): QuizState {
  switch (action.type) {
    case "reset":
      return initialQuizState;
    case "load-start":
      return { ...initialQuizState, step: "loading" };
    case "load-ok": {
      const base: QuizState = { ...initialQuizState, topic: action.topic };
      if (quizOf(action.topic).length === 0) return { ...base, step: "empty" };
      return { ...base, step: action.askRecall ? "recall" : "question" };
    }
    case "load-fail":
      return { ...initialQuizState, step: "load-failed", loadFailure: action.failure };
    case "recall-change":
      return { ...state, recallText: action.text };
    case "recall-skip":
      return { ...state, step: "question", recallSaving: false, recallFailure: null };
    case "recall-save-start":
      return { ...state, recallSaving: true, recallFailure: null };
    case "recall-save-ok":
      return { ...state, step: "question", recallSaving: false, recallFailure: null };
    case "recall-save-fail":
      return { ...state, recallSaving: false, recallFailure: action.failure };
    case "answer-change": {
      if (state.stage === "submitting") return state;
      const retryable = state.outcome?.kind === "failed" || state.outcome?.kind === "self-only";
      if (state.stage === "reviewed" && !retryable) return state;
      return { ...state, answer: action.answer };
    }
    case "submit-start":
      return {
        ...state,
        stage: "submitting",
        submitting: action.blank ? "recording" : "grading",
        outcome: action.blank ? { kind: "blank" } : null,
        showSelf: false,
        questionFailure: null,
      };
    case "submit-ok":
      return {
        ...state,
        stage: "reviewed",
        submitting: null,
        outcome: { kind: "graded", result: action.result },
        showSelf: false,
        questionFailure: null,
      };
    case "submit-self-only":
      return {
        ...state,
        stage: "reviewed",
        submitting: null,
        outcome: { kind: "self-only", title: action.title, detail: action.detail },
        showSelf: true,
        questionFailure: null,
      };
    case "submit-fail":
      return {
        ...state,
        stage: "reviewed",
        submitting: null,
        outcome: { kind: "failed", title: action.failure.title, detail: action.failure.detail },
        showSelf: false,
        questionFailure: null,
      };
    case "open-self":
      return { ...state, showSelf: true, questionFailure: null };
    case "self-start":
      return { ...state, submitting: "self", questionFailure: null };
    case "self-fail":
      return { ...state, submitting: null, questionFailure: action.failure };
    case "self-ok":
    case "next":
      return advance(state);
    case "summary-retry":
      return { ...state, summaryLoading: true, summaryFailure: null };
    case "summary-ok":
      return { ...state, topic: action.topic, summaryLoading: false, summaryFailure: null };
    case "summary-fail":
      return { ...state, summaryLoading: false, summaryFailure: action.failure };
    case "schedule-ok":
      if (!state.topic) return state;
      return {
        ...state,
        topic: {
          ...state.topic,
          nextReviewAt: action.nextReviewAt,
          intervalDays: action.intervalDays,
        },
      };
    default:
      return state;
  }
}

/**
 * 步骤正文的滚动容器：对话框是「标题 / 正文 / 按钮」三行网格，
 * 正文自己滚，窄屏一屏放不下时流程也能走完。
 */
export const STEP_BODY_CLASS = "flex min-h-0 flex-col gap-4 overflow-y-auto pr-1";

import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/client";
import type { RecallEntry } from "@/types/common";
import {
  BLANK_GRADE,
  classifyReviewResponse,
  daysUntil,
  describeFailure,
  describeInterval,
  fmtNextReview,
  gradeViewFromResult,
  hasRecallToday,
  initialQuizState,
  isBlankAnswer,
  isModelUnavailable,
  planSubmission,
  quizReducer,
  scheduleNote,
  type QuizState,
} from "./quiz-flow";
import { makeReviewResult, makeTopic } from "./test-helpers";

describe("提交计划", () => {
  it("空白答案本地直接判 0 分，不走模型判分", () => {
    expect(isBlankAnswer("")).toBe(true);
    expect(isBlankAnswer("   \n\t ")).toBe(true);
    expect(planSubmission("   ")).toEqual({ kind: "blank", score: 0 });
  });

  it("非空答案才交给模型对照参考答案判分", () => {
    expect(isBlankAnswer(" 蓝光 ")).toBe(false);
    expect(planSubmission("蓝光散射多")).toEqual({ kind: "grade" });
  });
});

describe("提交结果归类", () => {
  it("ok:true 是判分结果", () => {
    const result = makeReviewResult({ score: 3 });
    const classified = classifyReviewResponse(result);

    expect(classified.kind).toBe("graded");
    expect(classified.kind === "graded" && classified.result.score).toBe(3);
  });

  it("ok:false 是模型没给出可用结果，退到自评", () => {
    const classified = classifyReviewResponse({
      ok: false,
      source: "self",
      message: "自动评分不可用，请自评",
    });

    expect(classified).toEqual({
      kind: "self-only",
      title: "模型没给出可用结果",
      detail: "自动评分不可用，请自评",
    });
  });
});

describe("失败分类", () => {
  const upstream = new ApiError({
    kind: "upstream_unavailable",
    status: 200,
    code: "upstream_unavailable",
    message: "模型没给出可用结果，重试一次",
  });
  const network = new ApiError({
    kind: "network",
    status: 0,
    code: "",
    message: "连不上本地服务（127.0.0.1:8770），请确认它已启动",
  });

  it("区分「模型没给出可用结果」与「网络失败」", () => {
    expect(isModelUnavailable(upstream)).toBe(true);
    expect(isModelUnavailable(network)).toBe(false);
    expect(describeFailure(upstream).title).toBe("模型没给出可用结果");
    expect(describeFailure(network).title).toBe("网络失败");
    expect(describeFailure(network).kind).toBe("network");
  });

  it("sm2 没移植时给可读提示，其它 HTTP 错误用后端文案", () => {
    const sm2 = new ApiError({
      kind: "http",
      status: 501,
      code: "sm2 not ported yet",
      message: "请求失败（501 Not Implemented）",
    });
    const notFound = new ApiError({
      kind: "http",
      status: 404,
      code: "no such topic",
      message: "找不到对应的内容",
    });

    expect(describeFailure(sm2).detail).toContain("fsrs");
    expect(describeFailure(notFound).detail).toBe("找不到对应的内容");
  });

  it("解析失败与未知异常也有可读文案", () => {
    const parse = new ApiError({
      kind: "parse",
      status: 200,
      code: "",
      message: "服务返回的内容无法解析为 JSON",
    });

    expect(describeFailure(parse).title).toBe("服务返回的内容读不懂");
    expect(describeFailure(new Error("boom")).detail).toBe("boom");
    expect(describeFailure("x").kind).toBe("unknown");
  });
});

describe("日期文案", () => {
  const now = 1_800_000_000;

  it("fmtNextReview 与旧 fmtNext 同义", () => {
    expect(fmtNextReview(0, now)).toBe("未排");
    expect(fmtNextReview(now - 10, now)).toBe("今天该复习");
    expect(fmtNextReview(now + 86400, now)).toBe("明天复习");
    expect(fmtNextReview(now + 3 * 86400, now)).toBe("3 天后复习");
  });

  it("改期后的口径：已到期 / 明天 / N 天后", () => {
    expect(describeInterval(now - 86400, now)).toContain("已到期");
    expect(describeInterval(now + 86400, now)).toBe("明天");
    expect(describeInterval(now + 7 * 86400, now)).toBe("7 天后");
  });

  it("daysUntil 按天向上取整", () => {
    expect(daysUntil(now + 1, now)).toBe(1);
    expect(daysUntil(now + 86401, now)).toBe(2);
    expect(daysUntil(now - 1, now)).toBeLessThanOrEqual(0);
  });
});

describe("自由回忆", () => {
  const now = new Date(2026, 11, 16, 9, 0, 0);

  it("今天已经回忆过就跳过（按 at 的本地日期）", () => {
    const at = Math.floor(now.getTime() / 1000) - 3600;

    expect(hasRecallToday([{ at, atText: "2026-12-16T08:00:00", text: "x" }], now)).toBe(true);
    expect(
      hasRecallToday([{ at: at - 86400, atText: "2026-12-15T08:00:00", text: "x" }], now),
    ).toBe(false);
    expect(hasRecallToday([], now)).toBe(false);
    expect(hasRecallToday(undefined, now)).toBe(false);
  });

  it("没有 at 时退回 atText", () => {
    const entry = { atText: "2026-12-16T08:00:00", text: "x" } as unknown as RecallEntry;

    expect(hasRecallToday([entry], now)).toBe(true);
  });
});

describe("评分结果", () => {
  it("空白判分与后端规则分支一致", () => {
    expect(BLANK_GRADE).toMatchObject({ score: 0, verdict: "空白", correction: "没有作答" });
  });

  it("从响应里取分数、漏了什么、错在哪", () => {
    const view = gradeViewFromResult(makeReviewResult({ score: 1 }));

    expect(view.score).toBe(1);
    expect(view.verdict).toBe("基本答对");
    expect(view.missing).toEqual(["漏了前提"]);
    expect(view.correction).toBe("因果说反了");
  });

  it("排期提示：本轮答完给间隔，否则给还差几题", () => {
    expect(scheduleNote(makeReviewResult({ intervalDays: 5 }))).toBe("本轮答完，下次 5 天后复盘");
    expect(scheduleNote(makeReviewResult({ answered: 1, total: 3 }))).toBe(
      "本轮 1/3 题，答完统一排期",
    );
    expect(scheduleNote(makeReviewResult({ answered: 3, total: 3 }))).toBeNull();
  });
});

describe("流程 reducer", () => {
  const topic = makeTopic([
    { q: "q1", a: "a1" },
    { q: "q2", a: "a2" },
  ]);
  const loaded: QuizState = { ...initialQuizState, step: "question", topic };

  it("没有自测题时停在空状态", () => {
    const state = quizReducer(initialQuizState, {
      type: "load-ok",
      topic: makeTopic([]),
      askRecall: true,
    });

    expect(state.step).toBe("empty");
  });

  it("开了回忆就先回忆，否则直接做题", () => {
    expect(quizReducer(initialQuizState, { type: "load-ok", topic, askRecall: true }).step).toBe(
      "recall",
    );
    expect(quizReducer(initialQuizState, { type: "load-ok", topic, askRecall: false }).step).toBe(
      "question",
    );
  });

  it("空白答案进入记录态并立刻给出 0 分，非空答案才进入模型判分态", () => {
    const blank = quizReducer(loaded, { type: "submit-start", blank: true });

    expect(blank.stage).toBe("submitting");
    expect(blank.submitting).toBe("recording");
    expect(blank.outcome).toEqual({ kind: "blank" });

    const graded = quizReducer(loaded, { type: "submit-start", blank: false });

    expect(graded.submitting).toBe("grading");
    expect(graded.outcome).toBeNull();
  });

  it("判分后可以打开自评，自评落库成功进入下一题", () => {
    const reviewed = quizReducer(loaded, { type: "submit-ok", result: makeReviewResult() });
    const picking = quizReducer(reviewed, { type: "open-self" });
    const next = quizReducer(picking, { type: "self-ok" });

    expect(reviewed.outcome?.kind).toBe("graded");
    expect(picking.showSelf).toBe(true);
    expect(next.index).toBe(1);
    expect(next.stage).toBe("answering");
    expect(next.answer).toBe("");
  });

  it("最后一题答完进入小结并重新读话题", () => {
    const last: QuizState = { ...loaded, index: 1 };
    const summary = quizReducer(last, { type: "self-ok" });

    expect(summary.step).toBe("summary");
    expect(summary.summaryLoading).toBe(true);

    const done = quizReducer(summary, {
      type: "summary-ok",
      topic: makeTopic(topic.spec.quiz, { intervalDays: 5 }),
    });

    expect(done.summaryLoading).toBe(false);
    expect(done.topic?.intervalDays).toBe(5);
  });

  it("自评落库失败时停在原地，按钮留着再点一次", () => {
    const reviewed = quizReducer(loaded, { type: "submit-ok", result: makeReviewResult() });
    const saving = quizReducer(reviewed, { type: "self-start" });
    const failed = quizReducer(saving, {
      type: "self-fail",
      failure: { kind: "network", title: "网络失败", detail: "连不上本地服务" },
    });

    expect(saving.submitting).toBe("self");
    expect(failed.submitting).toBeNull();
    expect(failed.index).toBe(0);
    expect(failed.questionFailure?.title).toBe("网络失败");
  });

  it("判分后只有失败或退到自评时还能改作答", () => {
    const reviewed = quizReducer(loaded, { type: "submit-ok", result: makeReviewResult() });
    const locked = quizReducer(reviewed, { type: "answer-change", answer: "改了" });
    const failedState = quizReducer(loaded, {
      type: "submit-fail",
      failure: { kind: "network", title: "网络失败", detail: "连不上本地服务" },
    });
    const editable = quizReducer(failedState, { type: "answer-change", answer: "改了" });

    expect(locked.answer).toBe("");
    expect(editable.answer).toBe("改了");
  });
});

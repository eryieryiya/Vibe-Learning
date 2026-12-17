import { vi } from "vitest";
import type { QuizItem, TopicRecord } from "@/types/common";
import type { ReviewSubmitOkResponse } from "@/types/quiz";

/** 测试用的假后端：记录每次调用，按 URL 分发响应 */

export interface RecordedCall {
  url: string;
  method: string;
  body: unknown;
}

export interface StubReply {
  status?: number;
  json: unknown;
}

export type StubHandler = (body: unknown) => StubReply | Promise<StubReply>;

function makeResponse(status: number, json: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    text: async () => JSON.stringify(json),
  } as unknown as Response;
}

/** 把 fetch 换成按 URL 分发的假服务；没登记的 URL 回 404 */
export function stubFetch(handlers: Record<string, StubHandler>): RecordedCall[] {
  const calls: RecordedCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
      calls.push({ url, method, body });
      const handler = handlers[url];
      if (!handler) return makeResponse(404, { error: "not found" });
      const reply = await handler(body);
      return makeResponse(reply.status ?? 200, reply.json);
    }),
  );
  return calls;
}

/** 带自测题的话题记录；extra 覆盖顶层字段 */
export function makeTopic(quiz: QuizItem[], extra: Record<string, unknown> = {}): TopicRecord {
  return {
    id: "t1",
    question: "为什么天空是蓝的",
    createdAt: 0,
    tags: [],
    spec: {
      title: "天空为什么是蓝的",
      summary: "",
      tags: [],
      nodes: [],
      edges: [],
      steps: [],
      quiz,
    },
    turns: [],
    edits: [],
    reviews: [],
    intervalDays: 1,
    nextReviewAt: 0,
    myNote: "",
    ...extra,
  } as unknown as TopicRecord;
}

/** /api/review 的成功响应 */
export function makeReviewResult(
  overrides: Partial<ReviewSubmitOkResponse> = {},
): ReviewSubmitOkResponse {
  return {
    ok: true,
    source: "auto",
    score: 2,
    round: 1,
    scheduled: false,
    answered: 1,
    total: 2,
    reviews: 1,
    override: false,
    verdict: "基本答对",
    missing: ["漏了前提"],
    correction: "因果说反了",
    ...overrides,
  };
}

/** 设置里关掉「先回忆」，测试直接进做题 */
export const SETTINGS_NO_RECALL = { settings: { recall: { on: false } }, defaults: {} };

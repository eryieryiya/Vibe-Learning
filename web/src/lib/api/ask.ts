import { apiPost, type RequestOptions } from "@/lib/api/client";
import type {
  AskChatResponse,
  AskNewResponse,
  AskPatchResponse,
  AskRejectedResponse,
  AskRequest,
  AskResponse,
  ClarifyResponse,
} from "@/types/ask";

/**
 * POST /api/ask：提问与追问共用一个入口。
 * 模型没给出可用结果时后端返回 200 + {error: "upstream_unavailable"}，客户端会抛
 * ApiError(kind: "upstream_unavailable")；其余失败（网络、4xx）见 client.ts。
 */
export function ask(body: AskRequest, options?: RequestOptions): Promise<AskResponse> {
  return apiPost<AskResponse>("/api/ask", body, options);
}

/** 提问前定位：我已知道什么 / 我最卡哪一步（都可选） */
export interface AskExtras {
  knowns?: string[];
  stuck?: string;
}

/** 「画新的」：永远开新话题 */
export function askNew(
  question: string,
  extra?: AskExtras,
  options?: RequestOptions,
): Promise<AskResponse> {
  const body: AskRequest & AskExtras = { question, mode: "new" };
  if (extra?.knowns && extra.knowns.length > 0) body.knowns = extra.knowns;
  if (extra?.stuck && extra.stuck.trim() !== "") body.stuck = extra.stuck.trim();
  return ask(body, options);
}

/**
 * 「追问」：只作用于当前话题。默认让后端按意图判断（越界时返回 out_of_scope）。
 * 传 force 表示用户明确要求「就要文字回答」：强制留在这张图里，越界也只做文字回答。
 */
export function askFollowup(
  topicId: string,
  question: string,
  options?: RequestOptions,
  force = false,
): Promise<AskResponse> {
  return ask({ question, topicId, mode: force ? "follow" : "" }, options);
}

/** POST /api/clarify：先把问题澄清成 1-2 个选择题；模型不可用时返回空列表 + degraded */
export function clarify(question: string, options?: RequestOptions): Promise<ClarifyResponse> {
  return apiPost<ClarifyResponse>("/api/clarify", { question }, options);
}

export function isAskNew(response: AskResponse): response is AskNewResponse {
  return !("kind" in response);
}

export function isAskPatch(response: AskResponse): response is AskPatchResponse {
  return "kind" in response && response.kind === "patch";
}

export function isAskChat(response: AskResponse): response is AskChatResponse {
  return "kind" in response && response.kind === "chat";
}

export function isAskRejected(response: AskResponse): response is AskRejectedResponse {
  return (
    "kind" in response &&
    (response.kind === "out_of_scope" || response.kind === "too_big" || response.kind === "error")
  );
}

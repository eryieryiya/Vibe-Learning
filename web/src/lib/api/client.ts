import type { ApiErrorKind } from "@/types/common";

export type { ApiErrorKind };

/**
 * 类型化 API 客户端核心。后续子代理只扩展各自的域文件，不改本文件。
 *
 * 约定：
 * - 路径与 go/internal/api 的路由一字不差（/api/...、/healthz）。
 * - 非 GET 一律带 Content-Type: application/json（后端闸门否则 415）。
 * - 所有失败都规范化成 ApiError，调用方用 kind 区分「模型没给出可用结果」与「网络失败」。
 * - 2xx 里带 error 字段的响应（如 ask 的 upstream_unavailable、expand 的 expand_failed）也抛 ApiError，
 *   避免把失败当成功数据用；带 ok:false 的软失败（如「自动评分不可用，请自评」）原样返回给调用方。
 */

/** 后端表示「模型没给出可用结果」的错误码 */
export const UPSTREAM_UNAVAILABLE = "upstream_unavailable";

export interface ApiErrorInit {
  kind: ApiErrorKind;
  status: number;
  code: string;
  message: string;
  /** 后端返回的原始响应体（JSON 或文本），需要读额外字段（如 waitSec）时用 */
  data?: unknown;
  cause?: unknown;
}

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  /** HTTP 状态码；网络失败为 0 */
  readonly status: number;
  /** 后端返回的 error 字段；没有则为空串 */
  readonly code: string;
  readonly data?: unknown;

  constructor(init: ApiErrorInit) {
    super(init.message, { cause: init.cause });
    this.name = "ApiError";
    this.kind = init.kind;
    this.status = init.status;
    this.code = init.code;
    this.data = init.data;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** 任意异常 → 可直接展示给用户的一句话 */
export function apiErrorMessage(error: unknown): string {
  if (isApiError(error)) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "出了点问题，稍后再试";
}

export type QueryValue = string | number | boolean | null | undefined;
export type QueryParams = Record<string, QueryValue>;

export interface RequestOptions {
  signal?: AbortSignal;
  query?: QueryParams;
  headers?: Record<string, string>;
}

type Expect = "json" | "text";

const NETWORK_MESSAGE = "连不上本地服务（127.0.0.1:8770），请确认它已启动";
const PARSE_MESSAGE = "服务返回的内容无法解析为 JSON";

function httpMessage(status: number, statusText: string): string {
  switch (status) {
    case 400:
      return "请求有误，后端没有接受";
    case 401:
      return "需要先登录";
    case 403:
      return "跨站请求被拒绝";
    case 404:
      return "找不到对应的内容";
    case 405:
      return "这个接口不接受该请求方法";
    case 409:
      return "正在处理中，请稍候";
    case 429:
      return "今天的生成次数用完了，明天再来或注册账号";
    case 415:
      return "请求格式不被接受（需要 application/json）";
    case 500:
      return "后端处理失败";
    default:
      return statusText ? `请求失败（${status} ${statusText}）` : `请求失败（${status}）`;
  }
}

function messageForCode(code: string): string {
  switch (code) {
    case UPSTREAM_UNAVAILABLE:
      return "模型没给出可用结果，重试一次";
    case "expand_failed":
      return "补详解失败了，再试一次";
    case "busy":
      return "这个节点正在生成，等它完成";
    default:
      return `请求没有成功（${code}）`;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function buildUrl(path: string, query?: QueryParams): string {
  if (!query) return path;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    search.append(key, String(value));
  }
  const qs = search.toString();
  if (!qs) return path;
  return `${path}${path.includes("?") ? "&" : "?"}${qs}`;
}

function isAbort(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return isRecord(error) && (error as { name?: unknown }).name === "AbortError";
}

function networkError(error: unknown): ApiError {
  return new ApiError({
    kind: "network",
    status: 0,
    code: "",
    message: NETWORK_MESSAGE,
    cause: error,
  });
}

function parseJson(text: string, status: number): unknown {
  if (text.trim() === "") {
    throw new ApiError({ kind: "parse", status, code: "", message: PARSE_MESSAGE });
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new ApiError({ kind: "parse", status, code: "", message: PARSE_MESSAGE, cause: error });
  }
}

function softParse(text: string): unknown {
  if (text.trim() === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function throwIfErrorBody(data: unknown, status: number): void {
  if (!isRecord(data)) return;
  const code = data.error;
  if (typeof code !== "string" || code === "") return;
  const message =
    typeof data.message === "string" && data.message !== "" ? data.message : messageForCode(code);
  throw new ApiError({
    kind: code === UPSTREAM_UNAVAILABLE ? "upstream_unavailable" : "http",
    status,
    code,
    message,
    data,
  });
}

async function send(
  method: "GET" | "POST",
  path: string,
  body: unknown,
  options: RequestOptions | undefined,
  expect: Expect,
): Promise<unknown> {
  const url = buildUrl(path, options?.query);
  const headers: Record<string, string> = {
    Accept: expect === "json" ? "application/json" : "*/*",
    ...options?.headers,
  };
  const init: RequestInit = { method, headers, signal: options?.signal };
  if (method !== "GET") {
    // 闸门一：非 GET 必须是 application/json，否则后端直接 415
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body ?? {});
  }

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (isAbort(error, options?.signal)) throw error;
    throw networkError(error);
  }

  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    if (isAbort(error, options?.signal)) throw error;
    throw networkError(error);
  }

  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined") {
      window.dispatchEvent(new Event("vibe:auth-required"));
    }
    const data = softParse(text);
    const code = isRecord(data) && typeof data.error === "string" ? data.error : "";
    const message =
      isRecord(data) && typeof data.message === "string" && data.message !== ""
        ? data.message
        : httpMessage(response.status, response.statusText);
    throw new ApiError({ kind: "http", status: response.status, code, message, data: data ?? text });
  }

  if (expect === "text") return text;

  const data = parseJson(text, response.status);
  throwIfErrorBody(data, response.status);
  return data;
}

/** GET 一个 JSON 资源 */
export function apiGet<T>(path: string, options?: RequestOptions): Promise<T> {
  return send("GET", path, undefined, options, "json") as Promise<T>;
}

/** GET 一个文本资源（Markdown 笔记、导出文件） */
export function apiGetText(path: string, options?: RequestOptions): Promise<string> {
  return send("GET", path, undefined, options, "text") as Promise<string>;
}

/** POST 一个 JSON 资源；body 省略时发 {} */
export function apiPost<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
  return send("POST", path, body, options, "json") as Promise<T>;
}

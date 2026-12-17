import { apiGet, apiPost, type RequestOptions } from "@/lib/api/client";
import type { DoubtSource } from "@/types/common";
import type {
  DoubtAutoRequest,
  DoubtAutoResponse,
  DoubtCreateRequest,
  DoubtCreateResponse,
  DoubtsResponse,
  DoubtUpdateRequest,
  DoubtUpdateResponse,
} from "@/types/doubts";

/** GET /api/doubts?status=：疑点列表（不给 status 就是全部），附带未决条数 */
export function listDoubts(
  status?: string,
  options?: RequestOptions,
): Promise<DoubtsResponse> {
  return apiGet<DoubtsResponse>("/api/doubts", { ...options, query: { ...options?.query, status } });
}

/** POST /api/doubt：新建疑点（同一篇里未决的同文疑点会返回 duplicated） */
export function createDoubt(
  body: DoubtCreateRequest,
  options?: RequestOptions,
): Promise<DoubtCreateResponse> {
  return apiPost<DoubtCreateResponse>("/api/doubt", body, options);
}

/** POST /api/doubt/update：改状态；标为 resolved 时必须写 resolution，否则 400 */
export function updateDoubt(
  body: DoubtUpdateRequest,
  options?: RequestOptions,
): Promise<DoubtUpdateResponse> {
  return apiPost<DoubtUpdateResponse>("/api/doubt/update", body, options);
}

/** POST /api/doubt/auto：让模型自动核查未决疑点（一次最多 3 条） */
export function autoResolveDoubts(
  body: DoubtAutoRequest = {},
  options?: RequestOptions,
): Promise<DoubtAutoResponse> {
  return apiPost<DoubtAutoResponse>("/api/doubt/auto", body, options);
}

export type { DoubtSource };

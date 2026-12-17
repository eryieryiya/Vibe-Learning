import { apiGet, apiGetText, apiPost, type RequestOptions } from "@/lib/api/client";
import type { BackfillTagsResponse, ExportFormat, HealthResponse } from "@/types/misc";

/** GET /healthz：版本、运行时长、话题数、模型、数据目录 */
export function getHealth(options?: RequestOptions): Promise<HealthResponse> {
  return apiGet<HealthResponse>("/healthz", options);
}

/** GET /api/export?fmt=：整库导出（md 或 anki），返回文本 */
export function exportAll(fmt: ExportFormat, options?: RequestOptions): Promise<string> {
  return apiGetText("/api/export", { ...options, query: { ...options?.query, fmt } });
}

/** 整库导出的下载地址，给 <a href download> 用 */
export function exportDownloadUrl(fmt: ExportFormat): string {
  return `/api/export?fmt=${fmt}`;
}

/** POST /api/backfill-tags：给没有标签的话题批量打标 */
export function backfillTags(options?: RequestOptions): Promise<BackfillTagsResponse> {
  return apiPost<BackfillTagsResponse>("/api/backfill-tags", {}, options);
}

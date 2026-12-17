import { apiGet, type RequestOptions } from "@/lib/api/client";
import type { ReportResponse, StatsResponse } from "@/types/stats";

/** GET /api/stats：看板统计（话题、页数、待复习、答题、质检分布、标签分布、未决疑点、今日推荐） */
export function getStats(options?: RequestOptions): Promise<StatsResponse> {
  return apiGet<StatsResponse>("/api/stats", options);
}

/** GET /api/report：生成最近 7 天的周报（Markdown），同时落盘 */
export function getReport(options?: RequestOptions): Promise<ReportResponse> {
  return apiGet<ReportResponse>("/api/report", options);
}

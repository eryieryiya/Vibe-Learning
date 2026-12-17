import { apiGet, apiPost, type RequestOptions } from "@/lib/api/client";
import type { DueResponse, ScheduleRequest, ScheduleResponse } from "@/types/review";

/** GET /api/due：到期（有自测题且 nextReviewAt 已过）的话题 */
export function listDue(options?: RequestOptions): Promise<DueResponse> {
  return apiGet<DueResponse>("/api/due", options);
}

/** POST /api/schedule：手动改期，days 与 at 二选一 */
export function scheduleReview(
  body: ScheduleRequest,
  options?: RequestOptions,
): Promise<ScheduleResponse> {
  return apiPost<ScheduleResponse>("/api/schedule", body, options);
}

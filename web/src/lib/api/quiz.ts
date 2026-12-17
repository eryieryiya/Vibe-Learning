import { apiPost, type RequestOptions } from "@/lib/api/client";
import type {
  RecallRequest,
  RecallResponse,
  ReviewSubmitRequest,
  ReviewSubmitResponse,
} from "@/types/quiz";

/**
 * POST /api/review：提交一道题的作答。
 * 不给 selfScore / score 时由模型自动评分；模型不可用时返回 {ok: false, message}，前端退回自评。
 * 本轮全部答完才重排下次复习时间（scheduled: true）。
 */
export function submitReview(
  body: ReviewSubmitRequest,
  options?: RequestOptions,
): Promise<ReviewSubmitResponse> {
  return apiPost<ReviewSubmitResponse>("/api/review", body, options);
}

/** POST /api/recall：保存自测前的自由回忆 */
export function saveRecall(body: RecallRequest, options?: RequestOptions): Promise<RecallResponse> {
  return apiPost<RecallResponse>("/api/recall", body, options);
}

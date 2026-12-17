import { apiGet, apiPost, type RequestOptions } from "@/lib/api/client";
import type {
  QualityResponse,
  SweepRequest,
  SweepResponse,
  SweepStatusResponse,
} from "@/types/quality";

/** GET /api/quality/{id}：核查状态（off / pending / pass / revise / failed） */
export function getQuality(id: string, options?: RequestOptions): Promise<QualityResponse> {
  return apiGet<QualityResponse>(`/api/quality/${encodeURIComponent(id)}`, options);
}

/** GET /api/sweep：上次复检时间、候选话题与最近 5 次记录 */
export function getSweepStatus(options?: RequestOptions): Promise<SweepStatusResponse> {
  return apiGet<SweepStatusResponse>("/api/sweep", options);
}

/** POST /api/sweep：手动复检（核查模式为 off 时返回 {skipped}） */
export function runSweep(
  body: SweepRequest = {},
  options?: RequestOptions,
): Promise<SweepResponse> {
  return apiPost<SweepResponse>("/api/sweep", body, options);
}

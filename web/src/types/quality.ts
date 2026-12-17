import type { QualityInfo } from "@/types/common";

/** 质量核查状态与复检 */

export interface QualityResponse {
  id: string;
  quality: QualityInfo;
}

export interface SweepItem {
  id: string;
  title: string;
  status: string;
  issues: number;
  revised: boolean;
}

export interface SweepReport {
  at: number;
  source: string;
  checked: number;
  fixed: number;
  issues: number;
  items: SweepItem[];
}

/** GET /api/sweep：上次复检时间、候选与最近 5 次记录 */
export interface SweepStatusResponse {
  last: number;
  candidates: string[];
  history: SweepReport[];
}

export interface SweepRequest {
  limit?: number;
}

export type SweepResponse = SweepReport | { skipped: string };

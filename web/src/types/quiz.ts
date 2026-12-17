import type { GradeResult, ReviewPolicy } from "@/types/common";

/** 自测：自由回忆、逐题作答与评分提交 */

/** selfScore / score 都不给时走模型自动评分（空白答案直接 0 分，不调模型） */
export interface ReviewSubmitRequest {
  id: string;
  qIndex: number;
  answer: string;
  /** 自评 1-3；给了就不调模型 */
  selfScore?: number;
  score?: number;
}

export interface ReviewSubmitOkResponse {
  ok: true;
  source: "self" | "auto";
  score: number;
  round: number;
  /** 本轮全部答完才会重排下次复习时间 */
  scheduled: boolean;
  answered: number;
  total: number;
  reviews: number;
  /** 刚被自动评过的那条被自评覆盖 */
  override: boolean;
  intervalDays?: number;
  nextReviewAt?: number;
  policy?: ReviewPolicy;
  verdict?: string;
  missing?: string[];
  correction?: string;
  covered?: string[];
  rubric?: string;
  elapsed?: number;
}

/** 自动评分不可用，退回自评三按钮 */
export interface ReviewSubmitSelfResponse {
  ok: false;
  source: "self";
  message: string;
}

export type ReviewSubmitResponse = ReviewSubmitOkResponse | ReviewSubmitSelfResponse;

export interface RecallRequest {
  id: string;
  text: string;
}

export interface RecallResponse {
  ok: true;
  count: number;
  chars: number;
}

export type { GradeResult };

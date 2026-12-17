import type { Doubt, DoubtSource, DoubtStatus } from "@/types/common";

/** 疑点：列表、新建、改状态、自动核查 */

export interface DoubtsResponse {
  doubts: Doubt[];
  /** 未决（open）条数 */
  open: number;
}

export interface DoubtCreateRequest {
  topicId: string;
  text: string;
  source?: DoubtSource;
  page?: number | null;
  term?: string;
}

export type DoubtCreateResponse =
  | { ok: true; doubt: Doubt }
  | { ok: true; duplicated: true }
  | { ok: false; message: string };

export interface DoubtUpdateRequest {
  topicId: string;
  doubtId: string;
  status: DoubtStatus;
  /** 标为 resolved 时必须写结论，否则后端 400 */
  resolution?: string;
}

export interface DoubtUpdateResponse {
  ok: true;
  doubt: Doubt;
}

export interface DoubtAutoRequest {
  /** 不给就跨全部话题挑未决疑点 */
  topicId?: string;
  /** 1-3，默认 2 */
  limit?: number;
}

export interface DoubtAutoResult {
  ok: boolean;
  id?: string;
  verdict?: string;
  answer?: string;
  why?: string;
  changedPage?: number | null;
  error?: string;
  skipped?: boolean;
  status?: string;
}

export interface DoubtAutoResponse {
  ok: true;
  checked: number;
  resolved: number;
  accepted: number;
  fixed: number;
  results: DoubtAutoResult[];
}

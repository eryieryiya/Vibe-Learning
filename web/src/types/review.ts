/** 复习排期：到期列表与手动改期 */

export interface DueItem {
  id: string;
  title: string;
  question: string;
  nextReviewAt: number;
  reviews: number;
  intervalDays: number;
}

export interface DueResponse {
  due: DueItem[];
}

/** days（0-3650）与 at（秒/毫秒时间戳或 RFC3339、"2006-01-02T15:04"、"2006-01-02"）二选一 */
export interface ScheduleRequest {
  id: string;
  days?: number;
  at?: number | string;
}

export interface ScheduleResponse {
  ok: true;
  nextReviewAt: number;
  intervalDays: number;
}

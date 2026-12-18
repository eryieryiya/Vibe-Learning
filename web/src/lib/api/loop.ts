import { apiGet, apiGetText, apiPost, type RequestOptions } from "./client";

/** 五条理念落地：闭卷重建、每页 checkpoint、重讲、讲一遍、自学时段、举报、导入 */

export interface GradeFeedback {
  score: number;
  verdict: string;
  covered?: string[];
  missing?: string[];
  correction?: string;
}

export interface CheckpointResponse extends Partial<GradeFeedback> {
  ok: boolean;
  page?: number;
  at?: number;
  error?: string;
  message?: string;
}

export interface RebuildAnswer {
  page: number;
  text: string;
}

export interface RebuildPageResult extends GradeFeedback {
  page: number;
  unavailable?: boolean;
}

export interface RebuildResponse {
  ok: boolean;
  id?: string;
  at?: number;
  pages?: RebuildPageResult[];
  total?: { score: number; max: number; failed: number; answered: number };
  error?: string;
  message?: string;
}

export interface LectureGap {
  page: number;
  point: string;
}

export interface LectureResponse {
  ok: boolean;
  at?: number;
  questions?: string[];
  gaps?: LectureGap[];
  error?: string;
  message?: string;
}

export interface StudySlot {
  id: string;
  weekday: number; // 0=周日 .. 6=周六
  time: string; // HH:MM
  minutes: number;
}

export interface TodayNext {
  weekday: number;
  time: string;
  minutes: number;
  inMinutes: number;
  at: string;
  label: string;
}

export interface TodayResponse {
  today: StudySlot[];
  next: TodayNext | null;
  due: Array<{ id: string; title: string; question: string }>;
  dueCount: number;
  newQuestion: { topicId: string; question: string } | null;
}

/** POST /api/checkpoint：每页随堂检验 */
export function postCheckpoint(
  id: string,
  page: number,
  answer: string,
  options?: RequestOptions,
): Promise<CheckpointResponse> {
  return apiPost<CheckpointResponse>("/api/checkpoint", { id, page, answer }, options);
}

/** POST /api/rebuild：闭卷重建（逐页写要点，模型按页评分） */
export function postRebuild(
  id: string,
  answers: RebuildAnswer[],
  options?: RequestOptions,
): Promise<RebuildResponse> {
  return apiPost<RebuildResponse>("/api/rebuild", { id, answers }, options);
}

/** POST /api/reteach：按漏点重讲这一页 */
export function postReteach(
  id: string,
  page: number,
  missing: string[],
  options?: RequestOptions,
): Promise<{ ok: boolean; page?: number; detail?: string; message?: string }> {
  return apiPost("/api/reteach", { id, page, missing }, options);
}

/** POST /api/lecture：讲一遍（模型扮外行听众追问 + 报缺口） */
export function postLecture(id: string, text: string, options?: RequestOptions): Promise<LectureResponse> {
  return apiPost<LectureResponse>("/api/lecture", { id, text }, options);
}

/** GET /api/slots */
export function getSlots(options?: RequestOptions): Promise<{ slots: StudySlot[] }> {
  return apiGet<{ slots: StudySlot[] }>("/api/slots", options);
}

/** POST /api/slots */
export function saveSlots(
  slots: StudySlot[],
  options?: RequestOptions,
): Promise<{ ok: boolean; slots: StudySlot[] }> {
  return apiPost<{ ok: boolean; slots: StudySlot[] }>("/api/slots", { slots }, options);
}

/** GET /api/today：下一时段、到期话题、一个前沿问题 */
export function getToday(options?: RequestOptions): Promise<TodayResponse> {
  return apiGet<TodayResponse>("/api/today", options);
}

/** 日历订阅地址（给 <a href> 用） */
export function calendarUrl(): string {
  return "/api/calendar.ics";
}

/** POST /api/feedback：内容有误 / 报错 */
export function postFeedback(
  body: { topicId?: string; page?: number; reason: string; detail?: string; kind?: string },
  options?: RequestOptions,
): Promise<{ ok: boolean }> {
  return apiPost<{ ok: boolean }>("/api/feedback", body, options);
}

/** POST /api/import：导入本项目导出的 zip（base64） */
export function importZip(
  zipBase64: string,
  options?: RequestOptions,
): Promise<{ ok: boolean; imported?: Record<string, number>; message?: string }> {
  return apiPost("/api/import", { zipBase64 }, options);
}

export async function fetchCalendarText(options?: RequestOptions): Promise<string> {
  return apiGetText("/api/calendar.ics", options);
}

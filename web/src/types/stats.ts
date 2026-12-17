/** 看板统计与周报 */

export interface StatsFocus {
  kind: "weak" | "overdue" | "due";
  title: string;
  id: string;
  why: string;
}

export interface StatsUpcomingDay {
  date: string;
  n: number;
  today: boolean;
}

export interface StatsResponse {
  topics: number;
  withDetail: number;
  due: number;
  reviews: number;
  /** pass / revise / failed / pending / none 等状态计数 */
  quality: Record<string, number>;
  upcoming: StatsUpcomingDay[];
  streak: number;
  doubts: { open: number; stale: number; resolved: number };
  overdue: number;
  focus: StatsFocus | null;
  tags: Array<[string, number]>;
  pages: number;
}

export interface ReportResponse {
  ok: true;
  markdown: string;
  file: string;
}

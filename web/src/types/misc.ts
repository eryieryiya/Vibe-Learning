/** 杂项：健康检查、整库导出、批量补标签 */

export interface HealthResponse {
  ok: boolean;
  version: string;
  uptime: number;
  topics: number;
  model: string;
  dataDir: string;
  backend: string;
}

export type ExportFormat = "md" | "anki";

export type BackfillTagsResponse =
  | { ok: true; updated: number; total: number }
  | { ok: true; updated: 0; message: string }
  | { ok: false; message: string };

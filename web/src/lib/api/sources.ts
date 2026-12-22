import { apiGet, apiPost } from "./client";

/** 资料导入：粘贴文本或抓取公开网页，作为讲解依据并校验出处 */

export interface SourceSummary {
  id: string;
  title: string;
  kind: string;
  chars: number;
  origin?: string;
  createdAt: number;
  preview?: string;
}

export interface SourceListResponse {
  ok: boolean;
  sources: SourceSummary[];
}

export interface SourceCreateResponse {
  ok: boolean;
  source: SourceSummary;
}

export function listSources(): Promise<SourceListResponse> {
  return apiGet<SourceListResponse>("/api/sources");
}

export function createSource(body: { title?: string; text?: string; url?: string }): Promise<SourceCreateResponse> {
  return apiPost<SourceCreateResponse>("/api/sources", body);
}

export async function deleteSource(id: string): Promise<void> {
  const res = await fetch(`/api/sources/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

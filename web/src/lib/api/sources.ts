import { apiGet, apiPost } from "./client";

/** 资料导入：粘贴文本或抓取公开网页，作为讲解依据并校验出处 */

export interface SourceSummary {
  id: string;
  title: string;
  kind: string;
  chars: number;
  origin?: string;
  extractor?: string;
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

/** 上传文件导入资料：PDF / PPTX / 图片(OCR) / TXT / MD / HTML */
export async function uploadSource(file: File, title?: string): Promise<SourceCreateResponse> {
  const fd = new FormData();
  fd.append("file", file);
  if (title && title.trim()) fd.append("title", title.trim());
  const res = await fetch("/api/sources/upload", { method: "POST", body: fd, credentials: "same-origin" });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* 响应不是 JSON 时按无消息处理 */
  }
  if (!res.ok) {
    const d = (data ?? {}) as { message?: string; error?: string };
    throw new Error(d.message || d.error || `HTTP ${res.status}`);
  }
  return data as SourceCreateResponse;
}

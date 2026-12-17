import { apiGet, apiGetText, apiPost, type RequestOptions } from "@/lib/api/client";
import type {
  MyNoteRequest,
  MyNoteResponse,
  NotesExportResponse,
  NotesListResponse,
} from "@/types/notes";

/** GET /api/notes/list：笔记目录下的 .md 文件名 */
export function listNotes(options?: RequestOptions): Promise<NotesListResponse> {
  return apiGet<NotesListResponse>("/api/notes/list", options);
}

/** POST /api/notes/export：把全部话题导出成笔记并重建索引 */
export function exportAllNotes(options?: RequestOptions): Promise<NotesExportResponse> {
  return apiPost<NotesExportResponse>("/api/notes/export", {}, options);
}

/** GET /api/notes/index：重建并返回笔记索引（Markdown 文本） */
export function getNotesIndex(options?: RequestOptions): Promise<string> {
  return apiGetText("/api/notes/index", options);
}

/** GET /api/note/{id}.md：单篇笔记（Markdown 文本，后端带 attachment 头） */
export function getNoteMarkdown(id: string, options?: RequestOptions): Promise<string> {
  return apiGetText(`/api/note/${encodeURIComponent(id)}.md`, options);
}

/** 单篇笔记的下载地址，给 <a href download> 用 */
export function noteDownloadUrl(id: string): string {
  return `/api/note/${encodeURIComponent(id)}.md`;
}

/** POST /api/mynote：写下我的理解（整篇覆盖，最多 8000 字） */
export function saveMyNote(body: MyNoteRequest, options?: RequestOptions): Promise<MyNoteResponse> {
  return apiPost<MyNoteResponse>("/api/mynote", body, options);
}

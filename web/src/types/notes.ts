/** 笔记：文件列表、导出全部、索引、单篇 Markdown、我的理解 */

export interface NotesListResponse {
  dir: string;
  files: string[];
}

export interface NotesExportResponse {
  ok: true;
  exported: number;
  dir: string;
}

export interface MyNoteRequest {
  id: string;
  text: string;
}

export interface MyNoteResponse {
  ok: true;
  length: number;
}

import { apiGet, type RequestOptions } from "@/lib/api/client";
import type { SearchResponse, TermLookupResponse } from "@/types/search";

/** GET /api/search?q=：全文搜索，每篇一条，page 是首个命中页（0 表示标题或摘要命中） */
export function search(query: string, options?: RequestOptions): Promise<SearchResponse> {
  return apiGet<SearchResponse>("/api/search", {
    ...options,
    query: { ...options?.query, q: query },
  });
}

/** GET /api/term/{label}：按节点标签查它在各篇的出现位置 */
export function lookupTerm(label: string, options?: RequestOptions): Promise<TermLookupResponse> {
  return apiGet<TermLookupResponse>(`/api/term/${encodeURIComponent(label)}`, options);
}

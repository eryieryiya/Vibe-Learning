import type { TopicSpec } from "@/types/common";
import type { SearchResult } from "@/types/search";

/**
 * 搜索结果的按篇聚合。
 *
 * /api/search 每篇返回一行（page 是首个命中页，0 表示只命中标题或摘要）。
 * 这里把同 id 的行并成一条：页码去重升序，标题、摘要、标签取第一份非空的，
 * 顺序沿用后端给出的相关度排序。
 */

/** 一篇的聚合结果 */
export interface SearchGroup {
  id: string;
  title: string;
  tags: string[];
  snippet: string;
  /** 命中的页码（从 1 起，升序、去重）；空数组表示只命中标题或摘要 */
  pages: number[];
  /** 后端为这篇返回的行数 */
  hits: number;
  score: number;
}

function isPage(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/** 合并多组页码：去掉非法值与重复项，升序 */
export function mergePages(...lists: ReadonlyArray<readonly number[]>): number[] {
  const pages = new Set<number>();
  for (const list of lists) {
    for (const page of list) {
      if (isPage(page)) pages.add(page);
    }
  }
  return [...pages].sort((a, b) => a - b);
}

/** 把 /api/search 的行按篇合并 */
export function aggregateSearchResults(rows: readonly SearchResult[]): SearchGroup[] {
  const groups = new Map<string, SearchGroup>();
  for (const row of rows) {
    if (!row || typeof row.id !== "string" || row.id === "") continue;
    const hit = isPage(row.page);
    const tags = Array.isArray(row.tags) ? row.tags : [];
    const score = typeof row.score === "number" && Number.isFinite(row.score) ? row.score : 0;
    const existing = groups.get(row.id);
    if (!existing) {
      groups.set(row.id, {
        id: row.id,
        title: row.title || "",
        tags,
        snippet: row.snippet || "",
        pages: hit ? [row.page] : [],
        hits: 1,
        score,
      });
      continue;
    }
    existing.hits += 1;
    if (hit) existing.pages = mergePages(existing.pages, [row.page]);
    if (!existing.title && row.title) existing.title = row.title;
    if (!existing.snippet && row.snippet) existing.snippet = row.snippet;
    if (existing.tags.length === 0 && tags.length > 0) existing.tags = tags;
    if (score > existing.score) existing.score = score;
  }
  return [...groups.values()];
}

/**
 * 一篇里所有命中查询词的页码（从 1 起）。
 * 判定与后端一致：某页的 detail + caption 含查询词即算命中。
 */
export function hitPagesOfSpec(
  spec: TopicSpec | null | undefined,
  query: string,
): number[] {
  if (!query || !spec || !Array.isArray(spec.steps)) return [];
  const pages: number[] = [];
  spec.steps.forEach((step, index) => {
    const blob = `${step?.detail ?? ""}${step?.caption ?? ""}`;
    if (blob.includes(query)) pages.push(index + 1);
  });
  return pages;
}

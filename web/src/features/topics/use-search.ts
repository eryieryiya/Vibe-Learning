import { useEffect, useMemo, useState } from "react";
import { search } from "@/lib/api/search";
import { getTopic } from "@/lib/api/topics";
import {
  aggregateSearchResults,
  hitPagesOfSpec,
  type SearchGroup,
} from "./search-aggregate";
import { useResource } from "./use-resource";

export interface SearchState {
  /** 按篇聚合后的结果 */
  groups: SearchGroup[];
  /** 后端返回的命中行数 */
  hits: number;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/** GET /api/search?q=：查询词为空时不发请求 */
export function useTopicSearch(query: string): SearchState {
  const q = query.trim();
  const { data, error, loading, reload } = useResource(
    `search:${q}`,
    (signal) => search(q, { signal }),
    q !== "",
  );
  const rows = useMemo(() => (Array.isArray(data?.results) ? data.results : []), [data]);
  const groups = useMemo(() => aggregateSearchResults(rows), [rows]);

  return {
    groups,
    hits: rows.length,
    loading: q !== "" && loading,
    error: q !== "" ? error : null,
    reload,
  };
}

const PAGE_CONCURRENCY = 4;

/**
 * /api/search 每篇只给首个命中页。拿到结果后再按篇补拉话题记录，
 * 把这一篇里所有命中页都算出来（并发 4）；某篇拉失败就保留后端给的页码。
 */
export function useHitPages(ids: readonly string[], query: string): Record<string, number[]> {
  const key = JSON.stringify([query, ids]);
  const [state, setState] = useState<{ key: string; pages: Record<string, number[]> }>({
    key: "",
    pages: {},
  });

  useEffect(() => {
    const [q, all] = JSON.parse(key) as [string, string[]];
    if (q === "" || all.length === 0) return;
    const controller = new AbortController();
    let alive = true;
    void (async () => {
      let pages: Record<string, number[]> = {};
      for (let start = 0; start < all.length; start += PAGE_CONCURRENCY) {
        const chunk = all.slice(start, start + PAGE_CONCURRENCY);
        const settled = await Promise.allSettled(
          chunk.map((id) => getTopic(id, { signal: controller.signal })),
        );
        if (!alive) return;
        settled.forEach((result, index) => {
          if (result.status === "fulfilled") {
            pages = { ...pages, [chunk[index]]: hitPagesOfSpec(result.value.spec, q) };
          }
        });
        setState({ key, pages });
      }
    })();
    return () => {
      alive = false;
      controller.abort();
    };
  }, [key]);

  return state.key === key ? state.pages : {};
}

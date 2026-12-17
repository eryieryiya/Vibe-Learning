import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { topicPath } from "./paths";
import { mergePages, type SearchGroup } from "./search-aggregate";
import { useHitPages, useTopicSearch } from "./use-search";

const MAX_PAGE_CHIPS = 6;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 把查询词标出来；走 React 文本节点，不拼 HTML */
function Highlight({ text, query }: { text: string; query: string }): ReactNode {
  const keyword = query.trim();
  if (!keyword || !text) return text;
  const parts = text.split(new RegExp(`(${escapeRegExp(keyword)})`, "gi"));
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <mark key={index} className="rounded-sm bg-accent px-0.5 text-foreground">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

/** 全文搜索结果：按篇聚合，每篇列出命中的页码，点击页码直接跳到那一页 */
export function SearchResults({ query }: { query: string }) {
  const { groups, hits, loading, error, reload } = useTopicSearch(query);
  const extraPages = useHitPages(
    groups.map((group) => group.id),
    query,
  );

  return (
    <section aria-labelledby="search-results-heading" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="search-results-heading" className="text-base">
          搜索：{query}
        </h2>
        <span className="shrink-0 font-mono text-xs text-muted-foreground">
          {groups.length} 篇 / {hits} 处
        </span>
      </div>

      {loading ? (
        <div className="flex flex-col gap-2" aria-label="正在搜索">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-20 w-full" />
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="text-sm">
          <p className="text-destructive">{error}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={reload}>
            重试
          </Button>
        </div>
      ) : groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">没找到匹配内容。</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {groups.map((group) => (
            <SearchRow
              key={group.id}
              group={group}
              pages={mergePages(group.pages, extraPages[group.id] ?? [])}
              query={query}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function SearchRow({
  group,
  pages,
  query,
}: {
  group: SearchGroup;
  pages: number[];
  query: string;
}) {
  const shown = pages.slice(0, MAX_PAGE_CHIPS);
  const title = group.title || group.id;

  return (
    <li className="rounded-md border border-border bg-card px-3 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <Link
          to={topicPath(group.id, pages[0])}
          className="min-w-0 font-serif text-sm font-semibold text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Highlight text={title} query={query} />
        </Link>
        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
          {pages.length > 0 ? `${pages.length} 页命中` : "标题或摘要"}
        </span>
      </div>

      {group.snippet ? (
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
          <Highlight text={group.snippet} query={query} />
        </p>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {shown.map((page) => (
          <Link
            key={page}
            to={topicPath(group.id, page)}
            aria-label={`${title} 第 ${page} 页`}
            className="rounded-full border border-border px-2 py-0.5 font-mono text-[11px] text-brand outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            第 {page} 页
          </Link>
        ))}
        {pages.length > shown.length ? (
          <span className="text-[11px] text-muted-foreground">等 {pages.length} 页</span>
        ) : null}
        {group.tags.slice(0, 3).map((tag) => (
          <span key={tag} className="rounded-full bg-accent px-1.5 py-0.5 text-[11px] text-brand">
            {tag}
          </span>
        ))}
      </div>
    </li>
  );
}

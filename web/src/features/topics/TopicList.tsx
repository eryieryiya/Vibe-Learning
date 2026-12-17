import { useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { MASTERY_LABEL } from "@/lib/mastery";
import { cn } from "@/lib/utils";
import type { Mastery } from "@/types/common";
import type { TopicListItem } from "@/types/topics";
import { pageCount, pageLabel, pageSlice } from "./pagination";
import { topicPath } from "./paths";
import { useTopicBriefs, type DeleteResult, type TopicBrief } from "./use-topics";

interface TopicListProps {
  topics: TopicListItem[];
  /** 当前页，从 0 起 */
  page: number;
  onPageChange: (page: number) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onDelete: (id: string) => Promise<DeleteResult>;
  className?: string;
}

/** 话题列表：每页 20 条，悬停可删除（进回收站），底部显示 `1 / N · 共 M 条` */
export function TopicList({
  topics,
  page,
  onPageChange,
  loading,
  error,
  onRetry,
  onDelete,
  className,
}: TopicListProps) {
  const items = pageSlice(topics, page);
  const briefs = useTopicBriefs(items.map((item) => item.id));
  const [target, setTarget] = useState<TopicListItem | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const openDelete = (item: TopicListItem) => {
    setFailure(null);
    setTarget(item);
  };

  const closeDelete = () => {
    if (pending) return;
    setTarget(null);
    setFailure(null);
  };

  const confirmDelete = async () => {
    if (!target || pending) return;
    setPending(true);
    const result = await onDelete(target.id);
    setPending(false);
    if (result.ok) {
      setTarget(null);
      setFailure(null);
    } else {
      setFailure(result.message);
    }
  };

  const pages = pageCount(topics.length);
  const targetTitle = target ? target.title || target.question || target.id : "";

  return (
    <section aria-labelledby="topic-list-heading" className={cn("flex min-w-0 flex-col", className)}>
      <div className="flex items-baseline justify-between gap-2 px-2">
        <h2
          id="topic-list-heading"
          className="font-sans text-xs font-semibold tracking-wide text-muted-foreground"
        >
          学过的
        </h2>
        <span className="font-mono text-[11px] text-muted-foreground">{topics.length} 篇</span>
      </div>

      {loading ? (
        <div className="mt-2 flex flex-col gap-2 px-2" aria-label="正在加载话题">
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-14 w-full" />
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="mt-2 px-2 text-xs">
          <p className="text-destructive">{error}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
            重试
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="mt-2 px-2 text-xs text-muted-foreground">还没有。先问一句。</p>
      ) : (
        <ul className="mt-1 divide-y divide-border/70">
          {items.map((item) => (
            <TopicRow
              key={item.id}
              item={item}
              brief={briefs[item.id]}
              onDelete={() => openDelete(item)}
            />
          ))}
        </ul>
      )}

      {!loading && !error && topics.length > 0 ? (
        <div
          className={cn(
            "mt-2 flex items-center gap-2 px-1",
            pages > 1 ? "justify-between" : "justify-center",
          )}
        >
          {pages > 1 ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={page <= 0}
              onClick={() => onPageChange(page - 1)}
            >
              上一页
            </Button>
          ) : null}
          <span className="font-mono text-xs text-muted-foreground">
            {pageLabel(page, topics.length)}
          </span>
          {pages > 1 ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={page >= pages - 1}
              onClick={() => onPageChange(page + 1)}
            >
              下一页
            </Button>
          ) : null}
        </div>
      ) : null}

      <Dialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) closeDelete();
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>删除《{targetTitle}》？</DialogTitle>
            <DialogDescription>
              会移到回收站，随时可以恢复。它的概念卡会一并删除，课程回链会被清空，笔记跟着进回收站。
            </DialogDescription>
          </DialogHeader>
          {failure ? (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={closeDelete} disabled={pending}>
              取消
            </Button>
            <Button variant="destructive" onClick={() => void confirmDelete()} disabled={pending}>
              {pending ? "正在删除…" : failure ? "重试" : "移入回收站"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function TopicRow({
  item,
  brief,
  onDelete,
}: {
  item: TopicListItem;
  brief?: TopicBrief;
  onDelete: () => void;
}) {
  const title = item.title || item.question || "（无标题）";
  const summary = brief?.summary || (item.title ? item.question : "");
  // 没自测过就是「学过未测」，不用等记录；其余等补拉的记录
  const mastery: Mastery | null = brief?.mastery ?? (item.reviews === 0 ? "new" : null);
  const qualityFlag =
    item.quality === "revise" ? "已修订" : item.quality === "pass" ? "已核验" : "";
  const tags = Array.isArray(item.tags) ? item.tags : [];

  return (
    <li className="group relative">
      <Link
        to={topicPath(item.id)}
        className="block rounded-md px-2 py-2 pr-8 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {title}
          </span>
          {item.due ? (
            <Badge
              variant="outline"
              className="border-destructive/40 px-1.5 py-0 text-[11px] text-destructive"
            >
              到期
            </Badge>
          ) : null}
        </div>
        {summary ? (
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{summary}</p>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          {mastery ? (
            <Badge variant={mastery} className="px-1.5 py-0 text-[11px]">
              {MASTERY_LABEL[mastery]}
            </Badge>
          ) : null}
          <span className="font-mono">{item.steps} 页</span>
          {qualityFlag ? <span>{qualityFlag}</span> : null}
          {tags.slice(0, 3).map((tag) => (
            <span key={tag} className="rounded-full bg-accent px-1.5 py-0.5 text-brand">
              {tag}
            </span>
          ))}
          {tags.length > 3 ? <span>+{tags.length - 3}</span> : null}
        </div>
      </Link>
      <button
        type="button"
        onClick={onDelete}
        aria-label={`删除《${title}》`}
        title="删除（移入回收站）"
        className="absolute right-0.5 top-1.5 grid size-7 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  );
}

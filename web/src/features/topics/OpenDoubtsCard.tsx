import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { Doubt } from "@/types/common";
import { topicPath } from "./paths";

const MAX_SHOWN = 20;

/** 疑点来源文案，与旧版一致 */
const SOURCE_LABEL: Record<string, string> = {
  model: "模型自述",
  critic: "核查",
  quiz: "自测",
  user: "你",
  organize: "整理",
};

/** 未决疑点卡片（/api/doubts?status=open），点一条跳到它所在的话题页 */
export function OpenDoubtsCard({
  doubts,
  open,
  loading,
  error,
  onRetry,
}: {
  doubts: Doubt[];
  /** 未决总条数，后端给的可能比列表多 */
  open: number;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const shown = doubts.slice(0, MAX_SHOWN);
  const rest = doubts.length - shown.length;

  return (
    <section aria-labelledby="open-doubts-heading" className="flex flex-col gap-3 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="open-doubts-heading" className="text-base">
          未决疑点
        </h2>
        <span className="font-mono text-xs text-muted-foreground">{open} 条</span>
      </div>

      {loading ? (
        <div className="flex flex-col gap-2" aria-label="正在加载疑点">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-14 w-full" />
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="text-sm">
          <p className="text-destructive">{error}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
            重试
          </Button>
        </div>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">没有未决疑点。</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border/70">
          {shown.map((doubt) => {
            const page =
              typeof doubt.page === "number" && Number.isInteger(doubt.page) && doubt.page > 0
                ? doubt.page
                : null;
            const meta = [
              doubt.topic,
              page ? `第 ${page} 页` : "",
              SOURCE_LABEL[doubt.source] ?? doubt.source,
            ]
              .filter(Boolean)
              .join(" · ");
            const body = (
              <>
                <p className="line-clamp-3 text-sm leading-relaxed text-foreground">{doubt.text}</p>
                {meta ? <p className="mt-1 text-xs text-muted-foreground">{meta}</p> : null}
              </>
            );
            return (
              <li key={`${doubt.topicId ?? ""}:${doubt.id}`}>
                {doubt.topicId ? (
                  <Link
                    to={topicPath(doubt.topicId, page)}
                    className="block rounded-md px-2 py-2 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {body}
                  </Link>
                ) : (
                  <div className="px-2 py-2">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {rest > 0 ? (
        <p className="px-2 text-xs text-muted-foreground">还有 {rest} 条没有显示。</p>
      ) : null}
    </section>
  );
}

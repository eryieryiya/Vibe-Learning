import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { nowSeconds } from "@/lib/time";
import type { DueItem } from "@/types/review";
import { topicPath } from "./paths";

const DAY_SECONDS = 86400;

function overdueDays(nextReviewAt: number, now: number): number {
  if (!Number.isFinite(nextReviewAt) || nextReviewAt <= 0) return 0;
  return Math.max(0, Math.floor((now - nextReviewAt) / DAY_SECONDS));
}

function formatDays(days: number): string {
  if (!Number.isFinite(days)) return "0";
  return Number.isInteger(days) ? String(days) : days.toFixed(1);
}

/** 今天练这个：到期的话题（/api/due） */
export function DueCard({
  due,
  loading,
  error,
  onRetry,
}: {
  due: DueItem[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const now = nowSeconds();

  return (
    <section aria-labelledby="due-heading" className="rounded-md border border-border bg-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="due-heading" className="text-base">
          今天练这个
        </h2>
        <Link
          to="/review"
          className="shrink-0 text-xs text-brand underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          去复习
        </Link>
      </div>

      {loading ? (
        <div className="mt-3 flex flex-col gap-2" aria-label="正在加载到期话题">
          {[0, 1].map((row) => (
            <Skeleton key={row} className="h-12 w-full" />
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="mt-3 text-sm">
          <p className="text-destructive">{error}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
            重试
          </Button>
        </div>
      ) : due.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          今天没有到期的。想练的话，在左边提一个新问题。
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border/70">
          {due.map((item) => {
            const late = overdueDays(item.nextReviewAt, now);
            return (
              <li key={item.id}>
                <Link
                  to={topicPath(item.id)}
                  className="flex items-center justify-between gap-3 rounded-md px-2 py-2 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {item.title || item.question || "（无标题）"}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      已复盘 <span className="font-mono">{item.reviews ?? 0}</span> 次 · 间隔{" "}
                      <span className="font-mono">{formatDays(item.intervalDays)}</span> 天
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-xs text-destructive">
                    {late > 0 ? `逾期 ${late} 天` : "今天到期"}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

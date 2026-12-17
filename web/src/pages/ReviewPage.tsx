import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { QuizDialog } from "@/features/quiz/QuizDialog";
import { RescheduleDialog } from "@/features/quiz/RescheduleDialog";
import {
  daysUntil,
  describeFailure,
  formatDateTime,
  type Failure,
} from "@/features/quiz/quiz-flow";
import { listDue } from "@/lib/api/review";
import type { DueItem } from "@/types/review";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; items: DueItem[] }
  | { status: "failed"; failure: Failure };

function topicHref(id: string): string {
  return `/topic/${encodeURIComponent(id)}`;
}

function itemTitle(item: DueItem): string {
  return item.title || item.question || "（没有标题的话题）";
}

/** 到期时间、逾期天数、已复盘次数与当前间隔 */
function DueMeta({ item }: { item: DueItem }) {
  const nextReviewAt = typeof item.nextReviewAt === "number" ? item.nextReviewAt : 0;
  const overdueDays = nextReviewAt > 0 ? Math.max(0, -daysUntil(nextReviewAt)) : 0;
  return (
    <p className="mt-2 font-mono text-xs text-muted-foreground">
      已复盘 {item.reviews ?? 0} 次 · 间隔 {item.intervalDays ?? 1} 天 · 到期{" "}
      {formatDateTime(nextReviewAt)}
      {overdueDays > 0 ? ` · 逾期 ${overdueDays} 天` : ""}
    </p>
  );
}

/**
 * 复习页：到期列表与「今天练这个」。
 * 点开任意一条跳到 /topic/<id>；也可以就地自测或改期，结束后重新读一次到期列表。
 */
export default function ReviewPage() {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [quizTopic, setQuizTopic] = useState<string | null>(null);
  const [rescheduleTopic, setRescheduleTopic] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  // 每次 tick 变化（首屏或重试 / 对话框关闭后）在 effect 里异步读一次
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    void listDue({ signal: controller.signal }).then(
      (response) => {
        if (!alive) return;
        // 逾期最久的排最前，「今天练这个」取第一条
        const items = [...(response.due ?? [])].sort(
          (a, b) => (a.nextReviewAt || 0) - (b.nextReviewAt || 0),
        );
        setLoad({ status: "ready", items });
      },
      (error: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setLoad({ status: "failed", failure: describeFailure(error) });
      },
    );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [tick]);

  const reload = useCallback(() => {
    setLoad({ status: "loading" });
    setTick((current) => current + 1);
  }, []);

  const items = load.status === "ready" ? load.items : [];
  const featured = items[0];
  const rest = items.slice(1);

  return (
    <main className="page-fade mx-auto w-full max-w-4xl px-6 py-page">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl">复习</h1>
        {load.status === "ready" ? (
          <p className="font-mono text-xs text-muted-foreground">到期 {items.length} 条</p>
        ) : null}
      </header>

      {load.status === "loading" ? (
        <div className="mt-6 flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : null}

      {load.status === "failed" ? (
        <Alert variant="destructive" className="mt-6">
          <AlertTitle>{load.failure.title}</AlertTitle>
          <AlertDescription>
            <span>{load.failure.detail}。到期列表没读出来。</span>
            <Button type="button" size="sm" variant="outline" onClick={reload}>
              重试
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {load.status === "ready" && items.length === 0 ? (
        <Card className="mt-6">
          <CardContent className="flex flex-col items-start gap-3 py-6">
            <h2 className="text-lg">今天没有到期的复习</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              学过的内容会按间隔自己排到这里。想现在练，可以回首页提一个新问题，或到体系地图挑一个概念。
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link to="/">回首页</Link>
              </Button>
              <Button variant="outline" asChild>
                <Link to="/systems">看体系地图</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {featured ? (
        <section aria-labelledby="review-today" className="mt-6">
          <h2 id="review-today" className="sr-only">
            今天练这个
          </h2>
          <Card className="border-primary/30">
            <CardHeader>
              <p className="font-mono text-xs text-brand">今天练这个</p>
              <CardTitle className="text-lg">
                <Link
                  to={topicHref(featured.id)}
                  className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {itemTitle(featured)}
                </Link>
              </CardTitle>
              <CardDescription className="line-clamp-2">{featured.question}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <DueMeta item={featured} />
              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <Link to={topicHref(featured.id)}>打开话题</Link>
                </Button>
                <Button variant="outline" onClick={() => setQuizTopic(featured.id)}>
                  直接自测
                </Button>
                <Button variant="ghost" onClick={() => setRescheduleTopic(featured.id)}>
                  改期
                </Button>
              </div>
            </CardContent>
          </Card>
        </section>
      ) : null}

      {rest.length > 0 ? (
        <section aria-labelledby="review-due" className="mt-8">
          <h2 id="review-due" className="text-lg">
            其余到期
          </h2>
          <ul className="mt-3 flex flex-col gap-3">
            {rest.map((item) => (
              <li
                key={item.id}
                className="relative rounded-md border border-border bg-card p-4 transition-colors hover:border-primary/40"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-base">
                      <Link
                        to={topicHref(item.id)}
                        className="rounded-sm outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {itemTitle(item)}
                      </Link>
                    </h3>
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{item.question}</p>
                    <DueMeta item={item} />
                  </div>
                  <div className="relative z-10 flex shrink-0 gap-2">
                    <Button size="sm" variant="outline" onClick={() => setRescheduleTopic(item.id)}>
                      改期
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setQuizTopic(item.id)}>
                      自测
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <QuizDialog
        open={quizTopic !== null}
        onOpenChange={(next) => {
          if (next) return;
          setQuizTopic(null);
          reload();
        }}
        topicId={quizTopic ?? ""}
      />
      <RescheduleDialog
        open={rescheduleTopic !== null}
        onOpenChange={(next) => {
          if (next) return;
          setRescheduleTopic(null);
          reload();
        }}
        topicId={rescheduleTopic ?? ""}
        onScheduled={reload}
      />
    </main>
  );
}

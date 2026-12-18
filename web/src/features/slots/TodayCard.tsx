import { useEffect, useState } from "react";
import { CalendarClock, ChevronRight, RefreshCw } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { getToday, type TodayResponse } from "@/lib/api/loop";
import { useAskStore } from "@/features/ask/ask-store";

function humanIn(minutes: number): string {
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 60) return `${Math.max(0, minutes)} 分钟后`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} 小时后`;
  return `${Math.round(minutes / (24 * 60))} 天后`;
}

/** 首页「今天」卡：下一自学时段、到期话题、一个前沿问题 */
export function TodayCard() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const navigate = useNavigate();
  const setAskDraft = useAskStore((s) => s.setDraft);

  const load = () => {
    getToday().then(
      (res) => {
        setData(res);
        setFailed(false);
      },
      () => setFailed(true),
    );
  };

  useEffect(() => {
    load();
  }, []);

  if (failed) {
    return (
      <section aria-label="今天" className="rounded-md border border-border bg-card p-4">
        <p className="text-sm text-muted-foreground">「今天」没读出来。</p>
        <Button variant="outline" size="sm" className="mt-2" onClick={load}>
          <RefreshCw aria-hidden="true" />
          重试
        </Button>
      </section>
    );
  }

  if (!data) {
    return (
      <section aria-label="今天" className="rounded-md border border-border bg-card p-4">
        <p className="text-sm text-muted-foreground">正在看今天…</p>
      </section>
    );
  }

  const hasAnything = Boolean(data.next) || data.dueCount > 0 || Boolean(data.newQuestion);

  return (
    <section aria-labelledby="today-heading" className="rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="today-heading" className="flex items-center gap-1.5 text-base">
          <CalendarClock aria-hidden="true" className="size-4 text-brand" />
          今天
        </h2>
        <Link
          to="/settings"
          className="text-xs text-brand underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          设置自学时段
        </Link>
      </div>

      {data.next ? (
        <p className="mt-2 text-sm">
          下一时段：<span className="font-medium">{data.next.label}</span>
          <span className="text-muted-foreground">（{humanIn(data.next.inMinutes)}，{data.next.minutes} 分钟）</span>
        </p>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          还没有设时段。定一个每周固定时间，到点这里会出现当天该做的事。
        </p>
      )}

      <ul className="mt-3 flex flex-col gap-1.5 text-sm">
        <li className="flex flex-wrap items-center justify-between gap-2">
          <span>
            到期复习：<span className="font-medium">{data.dueCount}</span> 篇
          </span>
          {data.dueCount > 0 ? (
            <Link
              to="/review"
              className="inline-flex items-center text-xs text-brand underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              开始
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </Link>
          ) : (
            <span className="text-xs text-muted-foreground">今天没有到期的</span>
          )}
        </li>
        {data.newQuestion ? (
          <li className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0">
              一个新问题：<span className="text-muted-foreground">{data.newQuestion.question}</span>
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setAskDraft(data.newQuestion?.question ?? "");
                navigate("/");
              }}
            >
              拿去问
            </Button>
          </li>
        ) : null}
      </ul>

      {!hasAnything ? (
        <p className="mt-3 text-xs text-muted-foreground">
          这一格是空的：从上边问一个问题开始，学完会给「接着问」。
        </p>
      ) : null}
    </section>
  );
}

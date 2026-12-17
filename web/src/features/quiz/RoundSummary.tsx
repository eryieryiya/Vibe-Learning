import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DialogFooter } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { TopicRecord } from "@/types/common";
import type { ScheduleResponse } from "@/types/review";
import { SchedulePicker } from "./SchedulePicker";
import { STEP_BODY_CLASS, fmtNextReview, formatDateTime, type Failure } from "./quiz-flow";

/**
 * 这一轮答完：系统已经按表现重排了下次复习时间，这里把结果摆出来，
 * 并允许用户直接改期（明天 / 3 天后 / 一周 / 一个月 / 自选日期）。
 */
export function RoundSummary(props: {
  topicId: string;
  total: number;
  topic: TopicRecord | null;
  loading: boolean;
  failure: Failure | null;
  onRetry: () => void;
  onScheduled: (result: ScheduleResponse) => void;
  onClose: () => void;
}) {
  const { topicId, total, topic, loading, failure, onRetry, onScheduled, onClose } = props;
  const reviews = Array.isArray(topic?.reviews) ? topic.reviews.length : 0;
  const nextReviewAt = typeof topic?.nextReviewAt === "number" ? topic.nextReviewAt : 0;
  const intervalDays = typeof topic?.intervalDays === "number" ? topic.intervalDays : 1;

  return (
    <>
      <div className={STEP_BODY_CLASS}>
        {loading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-4 w-64" />
            <Skeleton className="h-4 w-56" />
          </div>
        ) : null}
        {failure ? (
          <Alert variant="destructive">
            <AlertTitle>{failure.title}</AlertTitle>
            <AlertDescription>
              <span>{failure.detail}。下面显示的是这一轮开始时的记录。</span>
              <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                重试
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}
        {!loading ? (
          <Card>
            <CardContent className="flex flex-col gap-2">
              <p className="text-sm">
                共 <span className="font-mono">{total}</span> 题，累计复盘{" "}
                <span className="font-mono">{reviews}</span> 次。
              </p>
              <p className="text-sm">
                下次复习：<span className="font-mono">{formatDateTime(nextReviewAt)}</span>
              </p>
              <p className="font-mono text-xs text-muted-foreground">
                间隔 {intervalDays} 天 · {fmtNextReview(nextReviewAt)}
              </p>
            </CardContent>
          </Card>
        ) : null}
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">下次什么时候问我，你定：</p>
          <SchedulePicker topicId={topicId} onScheduled={onScheduled} />
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          评分由模型对照参考答案给出（rubric v1）。不认同就点「我自己判断」覆盖，这些样本用来校准标准。间隔策略可以在「设置」里改。
        </p>
      </div>
      <DialogFooter>
        <Button onClick={onClose}>好</Button>
      </DialogFooter>
    </>
  );
}

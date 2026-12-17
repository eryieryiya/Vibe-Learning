import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { getTopic } from "@/lib/api/topics";
import { SchedulePicker } from "./SchedulePicker";
import {
  STEP_BODY_CLASS,
  describeFailure,
  fmtNextReview,
  formatDateTime,
  type Failure,
} from "./quiz-flow";

interface CurrentSchedule {
  status: "loading" | "ready" | "failed";
  nextReviewAt: number;
  intervalDays: number;
  failure: Failure | null;
}

const INITIAL: CurrentSchedule = {
  status: "loading",
  nextReviewAt: 0,
  intervalDays: 0,
  failure: null,
};

/**
 * 复习安排：手动指定下次复习时间（明天 / 3 天后 / 一周 / 一个月 / 自选日期）。
 * 写入的是用户指定的时间，不受系统建议约束；关闭时由父组件重新拉话题。
 */
export function RescheduleDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
  onScheduled?: () => void;
}) {
  const { open, onOpenChange, topicId, onScheduled } = props;
  const key = `${open}:${topicId}`;
  const [snap, setSnap] = useState<{ key: string; data: CurrentSchedule } | null>(null);
  const sessionRef = useRef(0);
  const current = open && snap?.key === key ? snap.data : INITIAL;

  useEffect(() => {
    if (!open || !topicId) return;
    const session = ++sessionRef.current;
    const requestKey = key;
    void (async () => {
      try {
        const topic = await getTopic(topicId);
        if (sessionRef.current !== session) return;
        setSnap({
          key: requestKey,
          data: {
            status: "ready",
            nextReviewAt: typeof topic.nextReviewAt === "number" ? topic.nextReviewAt : 0,
            intervalDays: typeof topic.intervalDays === "number" ? topic.intervalDays : 0,
            failure: null,
          },
        });
      } catch (error) {
        if (sessionRef.current !== session) return;
        setSnap({
          key: requestKey,
          data: {
            status: "failed",
            nextReviewAt: 0,
            intervalDays: 0,
            failure: describeFailure(error),
          },
        });
      }
    })();
    return () => {
      if (sessionRef.current === session) sessionRef.current += 1;
    };
  }, [open, topicId, key]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[calc(100dvh-3rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
        <DialogHeader>
          <DialogTitle>复习安排</DialogTitle>
          <DialogDescription>
            自测之后系统会按表现自动排。想手动指定就点下面，按你定的写入，不受系统建议影响。
          </DialogDescription>
        </DialogHeader>
        <div className={STEP_BODY_CLASS}>
          {current.status === "loading" ? <Skeleton className="h-4 w-56" /> : null}
          {current.status === "ready" ? (
            <p className="text-sm">
              现在：
              <span className="font-mono">{formatDateTime(current.nextReviewAt)}</span>
              <span className="text-muted-foreground">（{fmtNextReview(current.nextReviewAt)}）</span>
            </p>
          ) : null}
          {current.status === "failed" && current.failure ? (
            <Alert variant="destructive">
              <AlertTitle>{current.failure.title}</AlertTitle>
              <AlertDescription>
                {current.failure.detail}。没读到当前的复习时间，不影响改期。
              </AlertDescription>
            </Alert>
          ) : null}
          <SchedulePicker topicId={topicId} onScheduled={() => onScheduled?.()} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

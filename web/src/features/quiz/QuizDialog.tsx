import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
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
import { toast } from "@/components/ui/sonner";
import { getSettings } from "@/lib/api/settings";
import { getTopic } from "@/lib/api/topics";
import { saveRecall, submitReview } from "@/lib/api/quiz";
import type { TopicRecord } from "@/types/common";
import { QuestionStep } from "./QuestionStep";
import { RecallStep } from "./RecallStep";
import { RoundSummary } from "./RoundSummary";
import {
  STEP_BODY_CLASS,
  classifyReviewResponse,
  describeFailure,
  hasRecallToday,
  initialQuizState,
  isModelUnavailable,
  planSubmission,
  quizOf,
  quizReducer,
} from "./quiz-flow";

/** 设置里开了「先回忆」且今天还没回忆过，才走自由回忆这一步 */
async function shouldAskRecall(topic: TopicRecord): Promise<boolean> {
  try {
    const { settings } = await getSettings();
    if (!settings?.recall?.on) return false;
    return !hasRecallToday(topic.recalls);
  } catch {
    return false;
  }
}

/**
 * 自测：自由回忆 → 逐题作答 → 提交判分 → 答完重排下次复习时间。
 * 签名固定，父组件按 open / onOpenChange / topicId 传参；关闭时由父组件重新拉话题。
 */
export function QuizDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
}) {
  const { open, onOpenChange, topicId } = props;
  const [state, dispatch] = useReducer(quizReducer, initialQuizState);
  const [reloadToken, setReloadToken] = useState(0);
  // 关闭、换话题或卸载后，在途请求的结果一律作废
  const sessionRef = useRef(0);

  // 打开时读话题与设置；设置读不到就按旧行为直接做题
  useEffect(() => {
    if (!open) return;
    const session = ++sessionRef.current;
    dispatch({ type: "load-start" });
    if (!topicId) {
      dispatch({
        type: "load-fail",
        failure: { kind: "unknown", title: "没有话题", detail: "没拿到话题 ID" },
      });
      return;
    }
    void (async () => {
      try {
        const topic = await getTopic(topicId);
        const askRecall = await shouldAskRecall(topic);
        if (sessionRef.current !== session) return;
        dispatch({ type: "load-ok", topic, askRecall });
      } catch (error) {
        if (sessionRef.current !== session) return;
        dispatch({ type: "load-fail", failure: describeFailure(error) });
      }
    })();
    return () => {
      if (sessionRef.current === session) sessionRef.current += 1;
    };
  }, [open, topicId, reloadToken]);

  // 这一轮答完：重新读一次话题，把系统重排后的下次复习时间摆出来
  useEffect(() => {
    if (state.step !== "summary" || !state.summaryLoading) return;
    const session = sessionRef.current;
    void (async () => {
      try {
        const topic = await getTopic(topicId);
        if (sessionRef.current !== session) return;
        dispatch({ type: "summary-ok", topic });
      } catch (error) {
        if (sessionRef.current !== session) return;
        dispatch({ type: "summary-fail", failure: describeFailure(error) });
      }
    })();
  }, [state.step, state.summaryLoading, topicId]);

  const quiz = quizOf(state.topic);
  const question = quiz[state.index];

  async function submitAnswer() {
    if (!question) return;
    const retryable =
      state.stage === "answering" ||
      (state.stage === "reviewed" &&
        (state.outcome?.kind === "failed" || state.outcome?.kind === "self-only"));
    if (!retryable) return;

    const session = sessionRef.current;
    const plan = planSubmission(state.answer);
    dispatch({ type: "submit-start", blank: plan.kind === "blank" });
    try {
      // 不给 selfScore / score：空白答案后端走规则分支（0 分、不调模型），非空答案由模型判分
      const response = await submitReview({
        id: topicId,
        qIndex: state.index,
        answer: state.answer,
      });
      if (sessionRef.current !== session) return;
      const classified = classifyReviewResponse(response);
      if (classified.kind === "graded") {
        dispatch({ type: "submit-ok", result: classified.result });
      } else {
        dispatch({ type: "submit-self-only", title: classified.title, detail: classified.detail });
      }
    } catch (error) {
      if (sessionRef.current !== session) return;
      if (isModelUnavailable(error)) {
        const failure = describeFailure(error);
        dispatch({ type: "submit-self-only", title: failure.title, detail: failure.detail });
        return;
      }
      dispatch({ type: "submit-fail", failure: describeFailure(error) });
    }
  }

  async function sendSelfScore(score: number) {
    if (state.submitting === "self") return;
    const session = sessionRef.current;
    dispatch({ type: "self-start" });
    try {
      const response = await submitReview({
        id: topicId,
        qIndex: state.index,
        answer: state.answer,
        selfScore: score,
      });
      if (sessionRef.current !== session) return;
      if (!response.ok) {
        dispatch({
          type: "self-fail",
          failure: {
            kind: "unknown",
            title: "自评没有记上",
            detail: response.message || "后端没有接受这次自评",
          },
        });
        return;
      }
      // 刚被模型评过的那条会被覆盖（override: true），并按这个分数排期
      toast.success(
        response.override
          ? `已按你的判断记 ${score} 分，覆盖模型评分`
          : `已记 ${score} 分`,
      );
      dispatch({ type: "self-ok" });
    } catch (error) {
      if (sessionRef.current !== session) return;
      dispatch({ type: "self-fail", failure: describeFailure(error) });
    }
  }

  async function saveRecallText() {
    const session = sessionRef.current;
    dispatch({ type: "recall-save-start" });
    try {
      await saveRecall({ id: topicId, text: state.recallText.trim() });
      if (sessionRef.current !== session) return;
      toast.success("已记下你的回忆");
      dispatch({ type: "recall-save-ok" });
    } catch (error) {
      if (sessionRef.current !== session) return;
      dispatch({ type: "recall-save-fail", failure: describeFailure(error) });
    }
  }

  const topicTitle = state.topic?.spec?.title || state.topic?.question || "";
  let title = "自测";
  let description = topicTitle || `话题 ${topicId}`;
  let content: ReactNode;

  switch (state.step) {
    case "loading":
      description = "正在读取自测题…";
      content = (
        <div className={STEP_BODY_CLASS}>
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-6 w-3/4" />
          <Skeleton className="h-32 w-full" />
        </div>
      );
      break;
    case "load-failed":
      description = "没读到自测题";
      content = (
        <>
          <div className={STEP_BODY_CLASS}>
            <Alert variant="destructive">
              <AlertTitle>{state.loadFailure?.title ?? "出了点问题"}</AlertTitle>
              <AlertDescription>{state.loadFailure?.detail}</AlertDescription>
            </Alert>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              关闭
            </Button>
            <Button onClick={() => setReloadToken((token) => token + 1)}>重试</Button>
          </DialogFooter>
        </>
      );
      break;
    case "empty":
      description = "这条没有自测题";
      content = (
        <>
          <div className={STEP_BODY_CLASS}>
            <p className="text-sm leading-relaxed text-muted-foreground">
              这条没有自测题。点「补详解」可以补上，或重新画一条。
            </p>
          </div>
          <DialogFooter>
            <Button onClick={() => onOpenChange(false)}>好</Button>
          </DialogFooter>
        </>
      );
      break;
    case "recall":
      title = "先回忆，再做题";
      content = (
        <RecallStep
          value={state.recallText}
          saving={state.recallSaving}
          failure={state.recallFailure}
          onChange={(text) => dispatch({ type: "recall-change", text })}
          onSkip={() => dispatch({ type: "recall-skip" })}
          onSubmit={() => void saveRecallText()}
        />
      );
      break;
    case "question":
      content = question ? (
        <QuestionStep
          topicId={topicId}
          index={state.index}
          total={quiz.length}
          question={question}
          answer={state.answer}
          stage={state.stage}
          submitting={state.submitting}
          outcome={state.outcome}
          showSelf={state.showSelf}
          failure={state.questionFailure}
          onAnswerChange={(answer) => dispatch({ type: "answer-change", answer })}
          onSubmit={() => void submitAnswer()}
          onOpenSelf={() => dispatch({ type: "open-self" })}
          onSelfScore={(score) => void sendSelfScore(score)}
          onNext={() => dispatch({ type: "next" })}
        />
      ) : null;
      break;
    case "summary":
      title = "这一轮复盘完成";
      content = (
        <RoundSummary
          topicId={topicId}
          total={quiz.length}
          topic={state.topic}
          loading={state.summaryLoading}
          failure={state.summaryFailure}
          onRetry={() => dispatch({ type: "summary-retry" })}
          onScheduled={(result) =>
            dispatch({
              type: "schedule-ok",
              nextReviewAt: result.nextReviewAt,
              intervalDays: result.intervalDays,
            })
          }
          onClose={() => onOpenChange(false)}
        />
      );
      break;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[calc(100dvh-3rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {content}
      </DialogContent>
    </Dialog>
  );
}

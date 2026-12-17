import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import type { QuizItem } from "@/types/common";
import { GradePanel } from "./GradePanel";
import {
  BLANK_GRADE,
  SELF_SCORES,
  STEP_BODY_CLASS,
  gradeViewFromResult,
  isBlankAnswer,
  type Failure,
  type Outcome,
  type QuestionStage,
  type Submitting,
} from "./quiz-flow";

/**
 * 一道题：作答 → 交卷 → 评分结果（或退到自评）。
 * 判分结果与参考答案并排显示，方便对照自己漏在哪。
 */
export function QuestionStep(props: {
  topicId: string;
  index: number;
  total: number;
  question: QuizItem;
  answer: string;
  stage: QuestionStage;
  submitting: Submitting | null;
  outcome: Outcome | null;
  showSelf: boolean;
  failure: Failure | null;
  onAnswerChange: (value: string) => void;
  onSubmit: () => void;
  onOpenSelf: () => void;
  onSelfScore: (score: number) => void;
  onNext: () => void;
}) {
  const {
    topicId,
    index,
    total,
    question,
    answer,
    stage,
    submitting,
    outcome,
    showSelf,
    failure,
    onAnswerChange,
    onSubmit,
    onOpenSelf,
    onSelfScore,
    onNext,
  } = props;

  const isLast = index + 1 >= total;
  const selfOnly = outcome?.kind === "self-only";
  const failed = outcome?.kind === "failed";
  const blank = isBlankAnswer(answer);
  /** 失败或退到自评后，作答还能改，改完再提交 */
  const canSubmit = stage === "answering" || (stage === "reviewed" && (failed || selfOnly));
  const showReference = stage === "reviewed" || outcome?.kind === "blank";
  const view =
    outcome?.kind === "graded"
      ? gradeViewFromResult(outcome.result)
      : outcome?.kind === "blank"
        ? BLANK_GRADE
        : null;
  const selfSaving = submitting === "self";

  let footer: ReactNode;
  if (stage === "submitting") {
    footer = <Button disabled>{submitting === "recording" ? "记录中…" : "评分中…"}</Button>;
  } else if (stage === "answering") {
    footer = <Button onClick={onSubmit}>交卷看评价</Button>;
  } else if (failed) {
    footer = <Button onClick={onSubmit}>重试</Button>;
  } else if (showSelf || selfOnly) {
    footer = (
      <>
        {selfOnly ? (
          <Button variant="ghost" onClick={onSubmit} disabled={selfSaving}>
            再试一次自动评分
          </Button>
        ) : null}
        {SELF_SCORES.map((option) => (
          <Button
            key={option.score}
            variant="outline"
            disabled={selfSaving}
            onClick={() => onSelfScore(option.score)}
          >
            <span className="font-mono">{option.score}</span> {option.label}
          </Button>
        ))}
      </>
    );
  } else {
    footer = (
      <>
        <Button variant="outline" onClick={onOpenSelf}>
          我自己判断
        </Button>
        <Button onClick={onNext}>{isLast ? "完成这一轮" : "下一题"}</Button>
      </>
    );
  }

  return (
    <>
      <div className={STEP_BODY_CLASS}>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-muted-foreground">
            第 {index + 1} / {total} 题
          </span>
          <Progress
            value={index + 1}
            max={total}
            className="h-1.5"
            aria-label={`第 ${index + 1} 题，共 ${total} 题`}
          />
        </div>
        <h3 className="text-base leading-relaxed">{question.q}</h3>
        <Textarea
          value={answer}
          onChange={(event) => onAnswerChange(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && canSubmit) {
              event.preventDefault();
              onSubmit();
            }
          }}
          placeholder="先自己答。想不起来也写下想到的——这比直接看答案有用。"
          rows={6}
          className="min-h-32"
          disabled={!canSubmit}
          aria-label="我的作答"
          autoFocus
        />
        {stage === "submitting" && submitting === "grading" ? (
          <p className="text-sm text-muted-foreground" role="status">
            模型正在对照参考答案判分，通常 3–8 秒。
          </p>
        ) : null}
        {showReference ? (
          <div className="rounded-md border border-border bg-muted/40 p-3">
            <p className="text-xs font-medium text-muted-foreground">参考答案</p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{question.a}</p>
          </div>
        ) : null}
        {view ? (
          <GradePanel
            key={index}
            view={view}
            recording={outcome?.kind === "blank"}
            topicId={topicId}
            questionText={question.q}
          />
        ) : null}
        {view && blank ? (
          <p className="text-xs text-muted-foreground">空白答案直接记 0 分，不调模型。</p>
        ) : null}
        {outcome?.kind === "blank" ? (
          <p className="text-xs text-muted-foreground" role="status">
            正在记录这次作答…
          </p>
        ) : null}
        {outcome?.kind === "self-only" ? (
          <Alert>
            <AlertTitle>{outcome.title}</AlertTitle>
            <AlertDescription>{outcome.detail}。可以再试一次，或者自己评。</AlertDescription>
          </Alert>
        ) : null}
        {outcome?.kind === "failed" ? (
          <Alert variant="destructive">
            <AlertTitle>{outcome.title}</AlertTitle>
            <AlertDescription>{outcome.detail}。这次没提交上，作答还留着。</AlertDescription>
          </Alert>
        ) : null}
        {failure ? (
          <Alert variant="destructive">
            <AlertTitle>{failure.title}</AlertTitle>
            <AlertDescription>{failure.detail}。自评没记上，再点一次就好。</AlertDescription>
          </Alert>
        ) : null}
      </div>
      <DialogFooter>{footer}</DialogFooter>
    </>
  );
}

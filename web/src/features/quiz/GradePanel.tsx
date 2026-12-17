import { useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { apiErrorMessage } from "@/lib/api/client";
import { createDoubt } from "@/lib/api/doubts";
import { cn } from "@/lib/utils";
import { doubtTextFor, scoreToneClass, type GradeView } from "./quiz-flow";

type DoubtState = "idle" | "saving" | "done";

/**
 * 评分结果：0 到 3 分、漏了什么、错在哪，以及本轮排期提示。
 * 低分（0-1）给一个「记为疑点」入口，来源记为 quiz。
 */
export function GradePanel(props: {
  view: GradeView;
  /** 空白答案：本地已判 0 分，作答还在落库 */
  recording?: boolean;
  /** 给了才显示「记为疑点」 */
  topicId?: string;
  questionText?: string;
}) {
  const { view, recording = false, topicId, questionText } = props;
  const [doubt, setDoubt] = useState<DoubtState>("idle");
  const canMarkDoubt = Boolean(topicId && questionText) && view.score <= 1 && !recording;

  async function markDoubt() {
    if (!topicId || !questionText || doubt !== "idle") return;
    setDoubt("saving");
    try {
      const response = await createDoubt({
        topicId,
        text: doubtTextFor(questionText, view),
        source: "quiz",
      });
      if (!response.ok) {
        setDoubt("idle");
        toast.error(response.message || "疑点没记上");
        return;
      }
      setDoubt("done");
      toast.success("duplicated" in response ? "这条疑点已经在未决列表里" : "已记为疑点");
    } catch (error) {
      setDoubt("idle");
      toast.error(apiErrorMessage(error));
    }
  }

  return (
    <div className="rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={cn("font-mono text-2xl font-semibold", scoreToneClass(view.score))}>
          {view.score} <span className="text-sm font-normal text-muted-foreground">分</span>
        </span>
        {view.verdict ? <span className="text-sm font-medium">{view.verdict}</span> : null}
      </div>
      {view.missing.length > 0 ? (
        <div className="mt-3">
          <p className="text-xs font-medium text-muted-foreground">漏了</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed">
            {view.missing.map((item, position) => (
              <li key={`${position}-${item}`}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {view.correction ? (
        <div className="mt-3">
          <p className="text-xs font-medium text-muted-foreground">错在哪</p>
          <p className="mt-1 text-sm leading-relaxed">{view.correction}</p>
        </div>
      ) : null}
      {view.note ? (
        <p className="mt-3 font-mono text-xs text-muted-foreground">{view.note}</p>
      ) : null}
      {canMarkDoubt ? (
        <div className="mt-3">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void markDoubt()}
            disabled={doubt !== "idle"}
          >
            {doubt === "saving" ? "记为疑点…" : doubt === "done" ? "已记为疑点" : "记为疑点"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

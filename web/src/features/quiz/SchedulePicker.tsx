import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/sonner";
import { scheduleReview } from "@/lib/api/review";
import { cn } from "@/lib/utils";
import type { ScheduleRequest, ScheduleResponse } from "@/types/review";
import { describeFailure, describeInterval, formatDateTime } from "./quiz-flow";

/** 复习安排里的固定档位；「自选日期」走下面的日期框 */
const PRESETS = [
  { days: 1, label: "明天" },
  { days: 3, label: "3 天后" },
  { days: 7, label: "一周" },
  { days: 30, label: "一个月" },
] as const;

type Message =
  | { kind: "ok"; text: string }
  | { kind: "hint"; text: string }
  | { kind: "error"; title: string; detail: string };

/**
 * 手动改期：明天 / 3 天后 / 一周 / 一个月 / 自选日期。
 * 按用户指定的写入（POST /api/schedule），后端记 manualSchedule，不受系统建议约束。
 * 自测小结与「复习安排」对话框共用这一份。
 */
export function SchedulePicker(props: {
  topicId: string;
  onScheduled?: (result: ScheduleResponse) => void;
}) {
  const { topicId, onScheduled } = props;
  const dateId = useId();
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState("");
  const [message, setMessage] = useState<Message | null>(null);

  async function apply(body: Omit<ScheduleRequest, "id">) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await scheduleReview({ id: topicId, ...body });
      setMessage({
        kind: "ok",
        text: `已改为：${formatDateTime(result.nextReviewAt)}（${describeInterval(result.nextReviewAt)}）`,
      });
      toast.success("已改期");
      onScheduled?.(result);
    } catch (error) {
      const failure = describeFailure(error);
      setMessage({ kind: "error", title: failure.title, detail: failure.detail });
    } finally {
      setBusy(false);
    }
  }

  function applyDate() {
    if (!date) {
      setMessage({ kind: "hint", text: "先选个日期。" });
      return;
    }
    void apply({ at: date });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((preset) => (
          <Button
            key={preset.days}
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void apply({ days: preset.days })}
          >
            {preset.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor={dateId} className="text-xs text-muted-foreground">
            自选日期
          </Label>
          <Input
            id={dateId}
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            disabled={busy}
            className="w-44 font-mono"
          />
        </div>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={applyDate}>
          用这个日期
        </Button>
      </div>
      <p
        aria-live="polite"
        className={cn(
          "text-xs leading-relaxed",
          message?.kind === "error" ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {message
          ? message.kind === "error"
            ? `${message.title}：${message.detail}`
            : message.text
          : ""}
      </p>
    </div>
  );
}

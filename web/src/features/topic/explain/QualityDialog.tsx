import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { QualityInfo, QualityIssue } from "@/types/common";

const LEVEL_LABEL: Record<string, string> = {
  fact: "事实",
  logic: "逻辑",
  vague: "含糊",
  offtopic: "跑题",
};

const LEVEL_CLASS: Record<string, string> = {
  fact: "text-mastery-weak",
  logic: "text-mastery-learning",
  vague: "text-muted-foreground",
  offtopic: "text-muted-foreground",
};

/** 质量核查详情：分数、逐条问题与修订状态 */
export function QualityDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quality: QualityInfo | null | undefined;
  timedOut: boolean;
}) {
  const { open, onOpenChange, quality, timedOut } = props;
  const q: QualityInfo = quality ?? { status: "off" };
  const issues: QualityIssue[] = Array.isArray(q.issues) ? q.issues : [];
  const sc = q.scores;
  const hasScores = Boolean(sc && (sc.accuracy != null || sc.depth != null || sc.clarity != null));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-3rem)] max-w-xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
        <DialogHeader>
          <DialogTitle>质量核查</DialogTitle>
          <DialogDescription>
            模型对照原文逐页检查事实与逻辑，有问题的页会先列出来，必要时自动修订。
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">状态：</span>
            <Badge variant={timedOut || q.status === "failed" ? "weak" : q.status === "pass" ? "mastered" : "learning"}>
              {timedOut
                ? "核查超时"
                : q.status === "pending"
                  ? "核查中"
                  : q.status === "pass"
                    ? "已核验"
                    : q.status === "revise"
                      ? q.revised
                        ? "已修订"
                        : "待修订"
                      : q.status === "failed"
                        ? "核查失败"
                        : q.status === "off"
                          ? "未开启"
                          : "未核查"}
            </Badge>
            {q.criticModel ? (
              <span className="font-mono text-xs text-muted-foreground">{q.criticModel}</span>
            ) : null}
          </div>

          {hasScores ? (
            <div className="rounded-md border border-border bg-card px-3 py-2 text-sm">
              准确 <span className="font-mono">{sc?.accuracy ?? "—"}</span> · 深度{" "}
              <span className="font-mono">{sc?.depth ?? "—"}</span> · 清晰{" "}
              <span className="font-mono">{sc?.clarity ?? "—"}</span>
              <span className="ml-2 text-xs text-muted-foreground">（1–5 分）</span>
            </div>
          ) : null}

          {q.error ? <p className="text-sm text-destructive">核查失败原因：{q.error}</p> : null}

          {timedOut ? (
            <p className="text-sm text-muted-foreground">
              等了一分钟还没有结果，先不再轮询。可以刷新话题后重新查看，或者到「看板」里手动复检。
            </p>
          ) : q.status === "pending" ? (
            <p className="text-sm text-muted-foreground">正在核查，通常几秒到几十秒，有结果会自动切过来。</p>
          ) : issues.length === 0 ? (
            <p className="text-sm text-muted-foreground">没有发现事实或逻辑问题。</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {issues.map((issue, index) => (
                <li key={`${issue.page}-${index}`} className="rounded-md border border-border bg-card p-3">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-foreground">第 {issue.page} 页</span>
                    <span className={LEVEL_CLASS[issue.level] ?? "text-muted-foreground"}>
                      {LEVEL_LABEL[issue.level] ?? issue.level}
                    </span>
                  </div>
                  {issue.quote ? (
                    <blockquote className="mt-1.5 border-l-2 border-border pl-2 text-sm text-muted-foreground">
                      「{issue.quote}」
                    </blockquote>
                  ) : null}
                  <p className="mt-1.5 text-sm leading-relaxed">{issue.problem}</p>
                  {issue.fix ? (
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">改法：{issue.fix}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {q.revised ? (
            <p className="text-xs text-muted-foreground">
              已按上述意见修订过一轮，正文以修订后为准。
            </p>
          ) : null}
          {q.dailyCheck ? (
            <p className="font-mono text-xs text-muted-foreground">
              每日复检：{q.dailyCheck.status} · 问题 {q.dailyCheck.issues} 处
              {q.dailyCheck.fixed ? " · 已修订" : ""}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>关闭</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

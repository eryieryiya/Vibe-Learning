import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorMessage } from "@/lib/api/client";
import { postFeedback, postLecture, postRebuild, type LectureResponse, type RebuildResponse } from "@/lib/api/loop";
import { cn } from "@/lib/utils";
import { readableError } from "./explain/readable-error";

const SCORE_TEXT: Record<number, string> = { 0: "空白", 1: "没想起来", 2: "有卡顿", 3: "讲清了" };

function ScoreBadge({ score }: { score: number }) {
  const cls =
    score >= 3
      ? "border-primary/50 bg-accent text-brand"
      : score === 2
        ? "border-border bg-card text-foreground"
        : "border-destructive/40 bg-destructive/5 text-destructive";
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]", cls)}>
      {score} 分 · {SCORE_TEXT[score] ?? ""}
    </span>
  );
}

/** 闭卷重建：逐页凭记忆写要点，模型按页评分、报漏点、低分页记疑点 */
export function RebuildDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
  pages: Array<{ caption: string }>;
  onJump: (page: number) => void;
  onDone: () => void;
}) {
  const { open, onOpenChange, topicId, pages, onJump, onDone } = props;
  // 打开时由父级按条件挂载，状态每次都是新的
  const [answers, setAnswers] = useState<string[]>(() => pages.map(() => ""));
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<RebuildResponse | null>(null);
  const [error, setError] = useState("");

  const filled = answers.filter((t) => t.trim() !== "").length;

  async function submit() {
    if (busy || filled === 0) return;
    setBusy(true);
    setError("");
    try {
      const out = await postRebuild(
        topicId,
        answers.map((text, page) => ({ page, text })).filter((a) => a.text.trim() !== ""),
      );
      if (!out.ok) {
        setError(out.message || "没有评出来，稍后再试");
        return;
      }
      setRes(out);
      onDone();
    } catch (err) {
      setError(readableError(apiErrorMessage(err)) || "没有评出来，稍后再试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>闭卷重建</DialogTitle>
          <DialogDescription>
            {res
              ? "对照看一遍：漏掉的点已经记成疑点；回看对应页再重建一次。"
              : "合上讲解，凭记忆给每一页写一句主干 + 要点。没写或漏掉的会被点出来，不会扣分。"}
          </DialogDescription>
        </DialogHeader>

        {res ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">
              共 {res.total?.answered ?? 0} 页 · 合计 {res.total?.score ?? 0} / {res.total?.max ?? 0} 分 ·
              未过关 {res.total?.failed ?? 0} 页
            </p>
            {(res.pages ?? []).map((p) => (
              <div key={p.page} className="rounded-md border border-border bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">
                    第 {p.page + 1} 页{typeof p.score === "number" ? ` · ${p.verdict || ""}` : ""}
                  </p>
                  {p.unavailable ? (
                    <span className="text-[11px] text-muted-foreground">这一页没评出来</span>
                  ) : (
                    <ScoreBadge score={p.score} />
                  )}
                </div>
                {p.missing && p.missing.length > 0 ? (
                  <p className="mt-1.5 text-xs text-muted-foreground">漏了：{p.missing.join("；")}</p>
                ) : null}
                {p.correction ? <p className="mt-1 text-xs text-muted-foreground">{p.correction}</p> : null}
                <div className="mt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onJump(p.page);
                      onOpenChange(false);
                    }}
                  >
                    回看第 {p.page + 1} 页
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {pages.map((page, index) => (
              <div key={index} className="flex flex-col gap-1">
                <label htmlFor={`rebuild-${index}`} className="text-xs text-muted-foreground">
                  第 {index + 1} 页 · {page.caption || "未命名"}
                </label>
                <Textarea
                  id={`rebuild-${index}`}
                  value={answers[index] ?? ""}
                  onChange={(e) =>
                    setAnswers((prev) => {
                      const next = [...prev];
                      next[index] = e.target.value;
                      return next;
                    })
                  }
                  rows={2}
                  disabled={busy}
                  placeholder="凭记忆写：这一页的主干是什么，几个关键点是什么"
                  className="min-h-14 text-sm"
                />
              </div>
            ))}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        )}

        <DialogFooter>
          {res ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setRes(null);
                  setError("");
                }}
              >
                再重建一次
              </Button>
              <Button onClick={() => onOpenChange(false)}>关闭</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                取消
              </Button>
              <Button onClick={() => void submit()} disabled={busy || filled === 0}>
                {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {busy ? "评分中…" : `交卷（${filled}/${pages.length} 页）`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 讲一遍：用户写一段讲解，模型扮外行听众追问并对照骨架报缺口 */
export function LectureDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
  onDone: () => void;
}) {
  const { open, onOpenChange, topicId, onDone } = props;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<LectureResponse | null>(null);
  const [error, setError] = useState("");

  async function submit() {
    if (busy || text.trim().length < 20) return;
    setBusy(true);
    setError("");
    try {
      const out = await postLecture(topicId, text.trim());
      if (!out.ok) {
        setError(out.message || "听众模型没有回应，稍后再试");
        return;
      }
      setRes(out);
      onDone();
    } catch (err) {
      setError(readableError(apiErrorMessage(err)) || "没有回应，稍后再试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>讲一遍</DialogTitle>
          <DialogDescription>
            {res
              ? "听众问了这些；没讲到的点已记成疑点。"
              : "当作对面坐着一个从没听过的人：这是什么、为什么、举个例子。模型会扮听众追问，并对照结构找缺口。"}
          </DialogDescription>
        </DialogHeader>

        {res ? (
          <div className="flex flex-col gap-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">听众的追问</p>
              {res.questions && res.questions.length > 0 ? (
                <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-sm">
                  {res.questions.map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">听众没有追问。</p>
              )}
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">还没讲到的缺口</p>
              {res.gaps && res.gaps.length > 0 ? (
                <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-sm">
                  {res.gaps.map((g, i) => (
                    <li key={i}>
                      第 {g.page + 1} 页：{g.point}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">关键点都讲到了。</p>
              )}
            </div>
            {res.gaps && res.gaps.length > 0 ? (
              <p className="text-xs text-muted-foreground">这些缺口已写入疑点（来源：讲一遍）。</p>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={7}
              disabled={busy}
              placeholder="用你自己的话讲一遍：这是什么、为什么、举个例子……（至少 20 字）"
              className="text-sm leading-relaxed"
            />
            <p className="text-xs text-muted-foreground">已写 {text.trim().length} 字</p>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        )}

        <DialogFooter>
          {res ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setRes(null);
                  setError("");
                }}
              >
                再讲一遍
              </Button>
              <Button onClick={() => onOpenChange(false)}>关闭</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                取消
              </Button>
              <Button onClick={() => void submit()} disabled={busy || text.trim().length < 20}>
                {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {busy ? "听众正在听…" : "讲完了，让听众追问"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 内容有误 / 报错：落盘到 data/reports.jsonl */
export function ReportDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
  page: number;
}) {
  const { open, onOpenChange, topicId, page } = props;
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (busy || reason.trim() === "") return;
    setBusy(true);
    setError("");
    try {
      await postFeedback({ topicId, page, reason: reason.trim(), kind: "content" });
      setDone(true);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>报告问题</DialogTitle>
          <DialogDescription>这一页讲得不对、不清楚，或者程序出了错？写一句就好。</DialogDescription>
        </DialogHeader>
        {done ? (
          <p className="text-sm">收到，已经记下来了。</p>
        ) : (
          <div className="flex flex-col gap-2">
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="哪里不对 / 哪里不清楚"
              className="text-sm"
            />
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        )}
        <DialogFooter>
          {done ? (
            <Button onClick={() => onOpenChange(false)}>关闭</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                取消
              </Button>
              <Button onClick={() => void submit()} disabled={busy || reason.trim() === ""}>
                {busy ? "提交中…" : "提交"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

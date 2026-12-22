import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { listConcepts } from "@/lib/api/concepts";
import { cn } from "@/lib/utils";
import { SourcePicker } from "@/features/sources/SourcePicker";
import { ASK_INPUT_ID, useAskStore, type AskFailure } from "./ask-store";

function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds} 秒`;
  return `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, "0")} 秒`;
}

function failureHint(failure: AskFailure): string {
  if (failure.code === "question too long") return "问题太长，上限 300 字。输入已保留，删掉一些再试。";
  switch (failure.kind) {
    case "upstream_unavailable":
      return "模型没给出可用结果，输入已保留，可以直接重试。";
    case "network":
      return "没连上本地服务，输入已保留；确认服务在跑再重试。";
    default:
      return "输入已保留，可以重试。";
  }
}

/**
 * 「画新的」输入框（小版本，Task 6 重写）：
 * Ctrl+Enter 提交，永远开新话题；生成中显示已耗时；失败保留输入并给出原因与重试。
 */
export function AskBox({ className, autoFocus = false }: { className?: string; autoFocus?: boolean }) {
  const navigate = useNavigate();
  const draft = useAskStore((state) => state.draft);
  const status = useAskStore((state) => state.status);
  const startedAt = useAskStore((state) => state.startedAt);
  const failure = useAskStore((state) => state.failure);
  const created = useAskStore((state) => state.created);
  const setDraft = useAskStore((state) => state.setDraft);
  const knowns = useAskStore((state) => state.knowns);
  const stuck = useAskStore((state) => state.stuck);
  const toggleKnown = useAskStore((state) => state.toggleKnown);
  const setStuck = useAskStore((state) => state.setStuck);
  const submit = useAskStore((state) => state.submit);
  const ackCreated = useAskStore((state) => state.ackCreated);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const seenSeq = useRef(created?.seq ?? 0);
  const [now, setNow] = useState(() => Date.now());
  const [extraOpen, setExtraOpen] = useState(false);
  const [conceptNames, setConceptNames] = useState<string[]>([]);

  // 展开「已知 / 卡点」时再拉概念卡，最多取 12 个名字
  useEffect(() => {
    if (!extraOpen || conceptNames.length > 0) return;
    listConcepts().then(
      (res) => setConceptNames(res.concepts.map((c) => c.name).filter(Boolean).slice(0, 12)),
      () => {},
    );
  }, [extraOpen, conceptNames.length]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    if (status !== "generating") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    if (!created || created.seq === seenSeq.current) return;
    seenSeq.current = created.seq;
    ackCreated(created.seq);
    navigate(`/topic/${encodeURIComponent(created.id)}`);
  }, [created, navigate, ackCreated]);

  const generating = status === "generating";
  // now 可能停在上一轮生成的最后一次 tick，早于 startedAt 时按 0 算
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));

  return (
    <section
      aria-labelledby="ask-box-heading"
      data-tour="ask-box"
      className={cn("flex flex-col gap-2", className)}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="ask-box-heading"
          className="font-sans text-xs font-semibold tracking-wide text-muted-foreground"
        >
          画新的
        </h2>
        <span className="font-mono text-[11px] text-muted-foreground">Ctrl+Enter</span>
      </div>

      <Textarea
        id={ASK_INPUT_ID}
        ref={inputRef}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder="想弄懂什么？例如：为什么天空是蓝的"
        rows={3}
        aria-describedby="ask-box-note"
        className="min-h-20 resize-y bg-card"
      />

      <button
        type="button"
        onClick={() => setExtraOpen((v) => !v)}
        aria-expanded={extraOpen}
        className="self-start text-xs text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {extraOpen ? "收起「已知道 / 卡在哪」" : "补充：我已知道什么、卡在哪（可选）"}
        {!extraOpen && (knowns.length > 0 || stuck.trim() !== "") ? " · 已填" : ""}
      </button>

      {extraOpen ? (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-card p-2.5">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">我已知道（最多选 6 个）</p>
            {conceptNames.length === 0 ? (
              <p className="mt-1 text-[11px] text-muted-foreground">还没有概念卡；空着也能问。</p>
            ) : (
              <div className="mt-1 flex flex-wrap gap-1">
                {conceptNames.map((name) => {
                  const on = knowns.includes(name);
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleKnown(name)}
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        on
                          ? "border-primary bg-accent text-brand"
                          : "border-border text-muted-foreground hover:bg-accent/60",
                      )}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">我最卡的一步</p>
            <Input
              value={stuck}
              onChange={(event) => setStuck(event.target.value)}
              placeholder="可选；比如：为什么不是离太阳近所以热"
              className="mt-1 h-8 text-xs"
            />
          </div>
        </div>
      ) : null}

      <SourcePicker />

      <Button onClick={submit} disabled={generating || draft.trim() === ""}>
        {generating ? (
          <>
            <Loader2 className="animate-spin" aria-hidden="true" />
            画图中…
          </>
        ) : (
          "画给我看"
        )}
      </Button>

      <p id="ask-box-note" className="text-xs text-muted-foreground">
        这里永远开新的一篇，不碰当前打开的
      </p>

      {generating ? (
        <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
          生成中 · 已用时 <span className="font-mono">{formatElapsed(elapsed)}</span>。
          {elapsed >= 60
            ? "比平时慢，可以先去逛逛别的，回来还在。"
            : "要现想现画，通常 20–60 秒。"}
        </p>
      ) : null}

      {status === "error" && failure ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs"
        >
          <p className="text-destructive">{failure.message}</p>
          <p className="mt-1 text-muted-foreground">{failureHint(failure)}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={submit}>
            重试
          </Button>
        </div>
      ) : null}
    </section>
  );
}

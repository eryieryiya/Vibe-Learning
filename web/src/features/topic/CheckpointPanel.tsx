import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorMessage } from "@/lib/api/client";
import { postCheckpoint, postReteach, type CheckpointResponse } from "@/lib/api/loop";
import { cn } from "@/lib/utils";
import { useTopicStore } from "@/stores/topic";

/**
 * 每页随堂检验：读完一页写一句话，立刻拿到分数、漏点与下一步。
 * 低分时可以「按漏点重讲这一页」——重写正文后刷新记录。
 * 组件以 `${topicId}:${page}` 为 key 挂载，换页自动清空。
 */
export function CheckpointPanel({ topicId, page }: { topicId: string; page: number }) {
  const refresh = useTopicStore((s) => s.refresh);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState<"check" | "reteach" | null>(null);
  const [res, setRes] = useState<CheckpointResponse | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function check() {
    if (busy || answer.trim() === "") return;
    setBusy("check");
    setError("");
    setNote("");
    try {
      const out = await postCheckpoint(topicId, page, answer.trim());
      if (!out.ok) {
        setError(out.message || "没有评出来，稍后再试");
        return;
      }
      setRes(out);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function reteach() {
    if (busy || !res) return;
    setBusy("reteach");
    setError("");
    try {
      const out = await postReteach(topicId, page, res.missing ?? []);
      if (!out.ok) {
        setError(out.message || "模型没给出可用结果，稍后再试");
        return;
      }
      setNote("已按漏点重讲这一页，正文已更新。");
      await refresh().catch(() => {});
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      aria-label="随堂检验"
      className="mt-4 rounded-md border border-dashed border-border bg-card/60 p-3"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">随堂检验</h3>
        <span className="font-mono text-[11px] text-muted-foreground">第 {page + 1} 页</span>
      </div>
      <p className="mt-1 text-sm">合上这一页，用一句话说出它在讲什么、抓住了哪几个关键点。</p>
      <Textarea
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        rows={2}
        disabled={busy !== null}
        placeholder="比如：太阳高度角变小 → 单位面积受热变少，白天也变短……"
        className="mt-2 min-h-14 text-sm"
        aria-label="这一页的一句话"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => void check()} disabled={busy !== null || answer.trim() === ""}>
          {busy === "check" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {busy === "check" ? "看看中没中…" : "看看说得对不对"}
        </Button>
        {res ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setRes(null);
              setNote("");
            }}
            disabled={busy !== null}
          >
            再答一次
          </Button>
        ) : null}
      </div>

      {res ? (
        <div className="mt-3 rounded-md border border-border bg-card p-2.5 text-sm" role="status">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px]",
                res.score !== undefined && res.score >= 3
                  ? "border-primary/50 bg-accent text-brand"
                  : res.score === 2
                    ? "border-border text-foreground"
                    : "border-destructive/40 bg-destructive/5 text-destructive",
              )}
            >
              {res.score} 分 · {res.verdict || ""}
            </span>
            {res.missing && res.missing.length > 0 ? (
              <span className="text-xs text-muted-foreground">
                漏了：{res.missing.join("；")}
              </span>
            ) : null}
          </div>
          {res.correction ? (
            <p className="mt-1.5 text-xs text-muted-foreground">{res.correction}</p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {res.score !== undefined && res.score < 3 ? (
              <Button variant="outline" size="sm" onClick={() => void reteach()} disabled={busy !== null}>
                {busy === "reteach" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {busy === "reteach" ? "重讲中…" : "按漏点重讲这页"}
              </Button>
            ) : null}
            <button
              type="button"
              className="text-xs text-brand underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                const el = document.getElementById("explain-scroll");
                el?.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              回看这页正文
            </button>
          </div>
          {note ? <p className="mt-2 text-xs text-brand">{note}</p> : null}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}

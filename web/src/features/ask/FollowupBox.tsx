import { useEffect, useRef, useState } from "react";
import { Loader2, SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/sonner";
import {
  askFollowup,
  isAskChat,
  isAskPatch,
  isAskRejected,
} from "@/lib/api/ask";
import { apiErrorMessage, isApiError, type ApiErrorKind } from "@/lib/api/client";
import { renderMarkdown } from "@/lib/markdown";
import { useTopicStore } from "@/stores/topic";
import { useAskStore } from "@/features/ask/ask-store";
import { cn } from "@/lib/utils";

interface FollowupEntry {
  id: number;
  kind: "q" | "a" | "sys";
  text: string;
  /** 回答用 Markdown 渲染（chat 文字回答） */
  markdown?: boolean;
  actions?: Array<{ label: string; primary?: boolean; run: () => void }>;
}

let entrySeq = 0;

function failureMessage(error: unknown): string {
  const kind: ApiErrorKind | "unknown" = isApiError(error) ? error.kind : "unknown";
  if (kind === "upstream_unavailable") return "模型没给出可用结果，可以再问一次。";
  if (kind === "network") return "没连上本地服务，确认服务在跑再重试。";
  return apiErrorMessage(error);
}

/**
 * 「追问」输入框：只作用于当前话题。
 * Enter 发送、Shift+Enter 换行；没有话题时禁用。
 * 四类返回：patch（合并进当前图并高亮本次改动）、chat（只显示文字）、
 * out_of_scope / too_big（给出「去左边画新的」与「就要文字回答」两个按钮）、以及 error。
 */
export function FollowupBox({ topicId, className }: { topicId: string | null; className?: string }) {
  const [text, setText] = useState("");
  const [log, setLog] = useState<FollowupEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef(0);

  // 换话题（或组件卸载）时清空追问窗与在途标记
  const topicKey = topicId ?? "";
  const [lastTopic, setLastTopic] = useState(topicKey);
  if (lastTopic !== topicKey) {
    setLastTopic(topicKey);
    setLog([]);
    setText("");
    setBusy(false);
  }
  useEffect(() => {
    // 换话题后旧的在途请求结果作废（只在清理时 +1）
    return () => {
      sessionRef.current += 1;
    };
  }, [topicKey]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log]);

  function push(entry: Omit<FollowupEntry, "id">): number {
    const id = ++entrySeq;
    setLog((prev) => [...prev, { ...entry, id }].slice(-40));
    return id;
  }

  async function send(question: string, force = false): Promise<void> {
    const q = question.trim();
    if (!q || !topicId || busy) return;
    const session = sessionRef.current;
    setBusy(true);
    push({ kind: "q", text: q });
    try {
      const res = await askFollowup(topicId, q, undefined, force);
      if (session !== sessionRef.current) return;
      if (isAskPatch(res)) {
        const store = useTopicStore.getState();
        const current = store.record;
        if (current && current.id === topicId) {
          store.setRecord({
            ...current,
            spec: res.spec,
            turns: res.turns ?? current.turns ?? [],
            quality: res.quality ?? current.quality,
          });
          const pages = res.spec?.steps?.length ?? 0;
          const firstNew = res.info?.addedSteps?.[0];
          if (typeof firstNew === "number") store.goToStep(firstNew);
          else store.goToStep(Math.max(0, pages - 1));
          store.setTurnFocus(res.turnId);
        }
        const warnings = res.info?.warnings ?? [];
        const extra: string[] = [];
        if ((res.info?.addedNodes?.length ?? 0) > 0) extra.push(`加了 ${res.info.addedNodes.length} 个节点`);
        if ((res.info?.addedSteps?.length ?? 0) > 0) extra.push(`加了 ${res.info.addedSteps.length} 页`);
        if (extra.length) extra.push("已标出新节点来自第几问");
        const note = res.note || "已在图上补充";
        push({
          kind: "a",
          text: `${note}${extra.length ? `（${extra.join("，")}）` : ""}${
            warnings.length ? `｜${warnings.join("；")}` : ""
          }`,
        });
        void store.refresh().catch(() => undefined);
      } else if (isAskChat(res)) {
        push({
          kind: "a",
          text: res.answer || "（模型没有给出文字内容）",
          markdown: true,
        });
        // chat 会写入一条 turn，刷新记录才能让时间线看到
        void useTopicStore.getState().refresh().catch(() => undefined);
      } else if (isAskRejected(res) && (res.kind === "out_of_scope" || res.kind === "too_big")) {
        const head = res.kind === "out_of_scope" ? "这一问超出当前这张图：" : "这一问要动的地方太多：";
        push({
          kind: "sys",
          text: head + (res.message || ""),
          actions: [
            {
              label: "去左边画新的",
              primary: true,
              run: () => {
                useAskStore.getState().setDraft(q);
                window.requestAnimationFrame(() => {
                  const el = document.getElementById("ask-input");
                  if (el instanceof HTMLTextAreaElement) el.focus();
                });
              },
            },
            { label: "就要文字回答", run: () => void send(q, true) },
          ],
        });
      } else if (isAskRejected(res) && res.kind === "error") {
        push({
          kind: "sys",
          text: res.message || "追问失败，再试一次",
          actions: [{ label: "重试", primary: true, run: () => void send(q, force) }],
        });
      } else {
        push({ kind: "sys", text: "没有拿到可用的回答，再试一次。" });
      }
    } catch (error) {
      if (session !== sessionRef.current) return;
      const message = failureMessage(error);
      push({
        kind: "sys",
        text: message,
        actions: [{ label: "重试", primary: true, run: () => void send(q, force) }],
      });
      if (isApiError(error) && error.kind === "network") {
        toast.error(message);
      }
    } finally {
      if (session === sessionRef.current) setBusy(false);
    }
  }

  function submit(): void {
    const q = text.trim();
    if (!q || !topicId || busy) return;
    setText("");
    void send(q, false);
  }

  const disabled = !topicId || busy;

  return (
    <section
      aria-labelledby="followup-heading"
      data-tour="followup"
      className={cn("flex flex-col gap-2", className)}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="followup-heading"
          className="font-sans text-xs font-semibold tracking-wide text-muted-foreground"
        >
          追问 · 只对当前这篇
        </h2>
        <span className="font-mono text-[11px] text-muted-foreground">
          {topicId ? "Enter 发送 · Shift+Enter 换行" : "还没有话题"}
        </span>
      </div>

      {log.length > 0 ? (
        <div
          ref={logRef}
          role="log"
          aria-label="追问记录"
          className="flex max-h-72 flex-col gap-1.5 overflow-y-auto rounded-md border border-border bg-card/60 p-2"
        >
          {log.map((entry) => (
            <div
              key={entry.id}
              className={cn(
                "rounded-md px-2 py-1.5 text-sm leading-relaxed",
                entry.kind === "q"
                  ? "self-end bg-primary/10 text-foreground"
                  : entry.kind === "sys"
                    ? "bg-muted text-muted-foreground"
                    : "bg-accent/60 text-foreground",
              )}
            >
              {entry.markdown ? (
                <div className="md" dangerouslySetInnerHTML={{ __html: renderMarkdown(entry.text) }} />
              ) : (
                <p className="whitespace-pre-wrap">{entry.text}</p>
              )}
              {entry.actions && entry.actions.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {entry.actions.map((action) => (
                    <Button
                      key={action.label}
                      type="button"
                      size="sm"
                      variant={action.primary ? "default" : "outline"}
                      onClick={action.run}
                    >
                      {action.label}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex items-end gap-2">
        <Textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          disabled={disabled}
          placeholder={topicId ? "接着问：那如果……" : "先画一篇，再在这里追问"}
          rows={2}
          aria-label="追问当前话题"
          className="min-h-16 flex-1 resize-y bg-card"
        />
        <Button onClick={submit} disabled={disabled || text.trim() === ""} aria-label="发送追问">
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <SendHorizontal aria-hidden="true" />}
          {busy ? "追问中…" : "追问"}
        </Button>
      </div>
    </section>
  );
}

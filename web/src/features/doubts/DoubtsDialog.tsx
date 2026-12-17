import { useEffect, useState } from "react";
import { Loader2, Plus, Sparkles } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/sonner";
import { apiErrorMessage, isApiError } from "@/lib/api/client";
import { autoResolveDoubts, createDoubt, updateDoubt } from "@/lib/api/doubts";
import { getTopic } from "@/lib/api/topics";
import { useTopicStore } from "@/stores/topic";
import type { Doubt, DoubtStatus } from "@/types/common";

const STATUS_LABEL: Record<string, string> = {
  open: "未决",
  investigating: "追查中",
  resolved: "已解决",
  accepted: "存疑保留",
  dropped: "已排除",
};

const STATUS_VARIANT: Record<string, "weak" | "learning" | "mastered" | "none"> = {
  open: "weak",
  investigating: "learning",
  resolved: "mastered",
  accepted: "learning",
  dropped: "none",
};

const SOURCE_LABEL: Record<string, string> = {
  model: "模型自述",
  critic: "核查",
  quiz: "自测",
  user: "你",
  organize: "整理",
};

const VERDICT_LABEL: Record<string, string> = { resolved: "已定", accepted: "存疑", needs_user: "待你定" };

type Snapshot =
  | { key: string; status: "ready"; doubts: Doubt[] }
  | { key: string; status: "failed"; message: string };

function readable(error: unknown): string {
  if (isApiError(error) && error.kind === "http" && error.code && error.message === "请求有误，后端没有接受") {
    return error.code;
  }
  return apiErrorMessage(error);
}

/**
 * 疑点对话框：
 * 状态机 未决 open → 追查中 investigating → 已解决 resolved / 存疑保留 accepted / 已排除 dropped；
 * 支持新建疑点与自动核查；标为「已解决」必须写结论，没写结论时不允许关闭并提示补写。
 */
export function DoubtsDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
}) {
  const { open, onOpenChange, topicId } = props;
  const [tick, setTick] = useState(0);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const key = `${topicId}:${tick}`;

  const [newText, setNewText] = useState("");
  const [creating, setCreating] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoSummary, setAutoSummary] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolution, setResolution] = useState("");
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // 每次打开（换话题或重新打开）重置输入状态
  const openKey = `${open}:${topicId}`;
  const [lastOpenKey, setLastOpenKey] = useState(openKey);
  if (lastOpenKey !== openKey) {
    setLastOpenKey(openKey);
    setNewText("");
    setAutoSummary(null);
    setResolvingId(null);
    setResolution("");
    setResolveError(null);
    setActionError(null);
  }

  useEffect(() => {
    if (!open || !topicId) return;
    let alive = true;
    const controller = new AbortController();
    getTopic(topicId, { signal: controller.signal }).then(
      (record) => {
        if (!alive) return;
        setSnap({ key, status: "ready", doubts: Array.isArray(record.doubts) ? record.doubts : [] });
      },
      (error: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setSnap({ key, status: "failed", message: readable(error) });
      },
    );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [open, topicId, key]);

  const current = snap && snap.key === key ? snap : null;
  const loading = current === null;
  const failed = current?.status === "failed";
  const doubts = current && current.status === "ready" ? [...current.doubts].reverse() : [];
  const openCount = doubts.filter((d) => d.status === "open" || d.status === "investigating").length;
  const reload = () => setTick((n) => n + 1);

  async function addDoubt() {
    const text = newText.trim();
    if (!text || creating) return;
    setCreating(true);
    setActionError(null);
    try {
      const storeState = useTopicStore.getState();
      const page = storeState.topicId === topicId && !storeState.allMode ? storeState.step + 1 : null;
      const res = await createDoubt({ topicId, text, source: "user", page });
      if (!res.ok) {
        setActionError(res.message || "这条疑点没记上");
        return;
      }
      setNewText("");
      if ("duplicated" in res) toast.info("这条疑点已经在未决列表里");
      else toast.success("已记下这条疑点");
      reload();
    } catch (error) {
      setActionError(readable(error));
    } finally {
      setCreating(false);
    }
  }

  async function changeStatus(doubt: Doubt, status: DoubtStatus, resolutionText = "") {
    setUpdatingId(doubt.id);
    setActionError(null);
    try {
      await updateDoubt({ topicId, doubtId: doubt.id, status, resolution: resolutionText });
      setResolvingId(null);
      setResolution("");
      setResolveError(null);
      reload();
    } catch (error) {
      setActionError(readable(error));
    } finally {
      setUpdatingId(null);
    }
  }

  function confirmResolve(doubt: Doubt) {
    if (updatingId) return;
    const text = resolution.trim();
    if (!text) {
      setResolveError("解决必须写结论，否则还是没解决。请先补一句结论。");
      return;
    }
    setResolveError(null);
    void changeStatus(doubt, "resolved", text);
  }

  async function runAuto() {
    if (autoBusy) return;
    setAutoBusy(true);
    setAutoSummary(null);
    setActionError(null);
    try {
      const res = await autoResolveDoubts({ topicId, limit: 3 });
      const summary =
        res.checked === 0
          ? "没有需要核查的疑点。"
          : `查了 ${res.checked} 条：定下 ${res.resolved} 条，存疑 ${res.accepted} 条，修订 ${res.fixed} 页。`;
      setAutoSummary(summary);
      toast.success("自动核查完成", { description: summary });
      reload();
    } catch (error) {
      const message = readable(error);
      setActionError(message);
      toast.error(message, { action: { label: "重试", onClick: () => void runAuto() } });
    } finally {
      setAutoBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-3rem)] max-w-2xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
        <DialogHeader>
          <DialogTitle>疑点{openCount > 0 ? ` · ${openCount} 条未决` : ""}</DialogTitle>
          <DialogDescription>
            未决 → 追查中 → 已解决 / 存疑保留 / 已排除。标为「已解决」必须写结论，未决疑点会让这篇不算已掌握。
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
          {autoSummary ? (
            <Alert>
              <AlertTitle>自动核查结果</AlertTitle>
              <AlertDescription>{autoSummary}</AlertDescription>
            </Alert>
          ) : null}
          {actionError ? (
            <Alert variant="destructive">
              <AlertTitle>操作没有成功</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          ) : null}

          {loading ? (
            <div className="flex flex-col gap-2" aria-label="正在加载疑点">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : failed ? (
            <Alert variant="destructive">
              <AlertTitle>疑点没读出来</AlertTitle>
              <AlertDescription>
                <span>{current?.message}</span>
                <Button type="button" size="sm" variant="outline" onClick={reload}>
                  重试
                </Button>
              </AlertDescription>
            </Alert>
          ) : doubts.length === 0 ? (
            <p className="text-sm text-muted-foreground">没有疑点。读到讲不清的地方，可以在下面记一条。</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {doubts.map((doubt) => {
                const closed = doubt.status === "resolved" || doubt.status === "dropped";
                const isResolving = resolvingId === doubt.id;
                const busy = updatingId === doubt.id;
                const metaParts = [
                  doubt.topic,
                  doubt.page ? `第 ${doubt.page} 页` : "",
                  `来自 ${SOURCE_LABEL[doubt.source] ?? doubt.source}`,
                  doubt.verdict ? VERDICT_LABEL[doubt.verdict] ?? doubt.verdict : "",
                ].filter(Boolean);
                return (
                  <li key={doubt.id} className="rounded-md border border-border bg-card p-3">
                    <div className="flex items-start gap-2">
                      <Badge variant={STATUS_VARIANT[doubt.status] ?? "none"} className="mt-0.5 shrink-0">
                        {STATUS_LABEL[doubt.status] ?? doubt.status}
                      </Badge>
                      <p className="min-w-0 flex-1 text-sm leading-relaxed">{doubt.text}</p>
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">{metaParts.join(" · ")}</p>
                    {doubt.resolution ? (
                      <p className="mt-1.5 rounded-sm bg-muted px-2 py-1 text-xs leading-relaxed">
                        结论：{doubt.resolution}
                      </p>
                    ) : null}

                    {!closed && !isResolving ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {doubt.status !== "investigating" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={updatingId !== null}
                            onClick={() => void changeStatus(doubt, "investigating")}
                          >
                            标记追查中
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={updatingId !== null}
                          onClick={() => {
                            setResolvingId(doubt.id);
                            setResolution("");
                            setResolveError(null);
                            setActionError(null);
                          }}
                        >
                          解决
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={updatingId !== null}
                          onClick={() => void changeStatus(doubt, "accepted")}
                        >
                          存疑保留
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={updatingId !== null}
                          onClick={() => void changeStatus(doubt, "dropped")}
                        >
                          已排除
                        </Button>
                      </div>
                    ) : null}

                    {isResolving ? (
                      <div className="mt-2 flex flex-col gap-1.5">
                        <Textarea
                          value={resolution}
                          onChange={(event) => {
                            setResolution(event.target.value);
                            if (resolveError) setResolveError(null);
                          }}
                          placeholder="结论是什么？写一句，会记进笔记。"
                          rows={2}
                          aria-label="解决结论"
                          aria-invalid={resolveError ? true : undefined}
                          autoFocus
                          disabled={busy}
                        />
                        {resolveError ? (
                          <p role="alert" className="text-xs text-destructive">
                            {resolveError}
                          </p>
                        ) : null}
                        <div className="flex flex-wrap gap-1.5">
                          <Button size="sm" disabled={busy} onClick={() => confirmResolve(doubt)}>
                            {busy ? "保存中…" : "确认已解决"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                              setResolvingId(null);
                              setResolution("");
                              setResolveError(null);
                            }}
                          >
                            取消
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          <section aria-labelledby="new-doubt-heading" className="flex flex-col gap-1.5 border-t border-border pt-3">
            <h3 id="new-doubt-heading" className="font-sans text-xs font-semibold tracking-wide text-muted-foreground">
              记一条新疑点
            </h3>
            <div className="flex gap-2">
              <Input
                value={newText}
                onChange={(event) => setNewText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void addDoubt();
                  }
                }}
                placeholder="这段话哪里没讲清？写一句，我来记着"
                maxLength={200}
                disabled={creating}
                aria-label="新疑点内容"
              />
              <Button variant="outline" onClick={() => void addDoubt()} disabled={creating || newText.trim() === ""}>
                {creating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
                记下
              </Button>
            </div>
          </section>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => void runAuto()}
            disabled={autoBusy || openCount === 0}
            title={openCount === 0 ? "没有未决疑点" : "让模型自动核查未决疑点"}
          >
            {autoBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
            {autoBusy ? "核查中…" : `自动查${openCount ? ` ${Math.min(openCount, 3)} 条` : ""}`}
          </Button>
          <Button onClick={() => onOpenChange(false)}>关闭</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

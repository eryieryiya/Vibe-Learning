import { useEffect, useState } from "react";
import { Link2, Loader2, Trash2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/sonner";
import { apiErrorMessage } from "@/lib/api/client";
import {
  deleteConcept,
  getConcept,
  linkConcepts,
  suggestForConcept,
  unlinkConcepts,
} from "@/lib/api/concepts";
import { lookupTerm } from "@/lib/api/search";
import { MASTERY_LABEL } from "@/lib/mastery";
import { useNavigate } from "react-router-dom";
import type { ConceptCard, ConceptDetailResponse, ConceptSuggestion } from "@/types/concepts";
import type { TermTopic } from "@/types/search";
import type { Mastery } from "@/types/common";

const LINK_TYPE_LABEL: Record<string, string> = {
  prereq: "前置",
  part_of: "包含",
  related: "相关",
};

interface DetailSnapshot {
  key: string;
  status: "ready" | "failed";
  data: ConceptDetailResponse | null;
  message: string;
}

interface ExtraSnapshot {
  key: string;
  termStatus: "ready" | "failed";
  topics: TermTopic[];
  termMessage: string;
  suggestStatus: "ready" | "failed";
  suggestions: ConceptSuggestion[];
  suggestMessage: string;
}

function masteryOf(card: ConceptCard | undefined): Mastery {
  if (!card) return "none";
  const st = card.status;
  if (st?.mastered) return "mastered";
  if (!st || !st.total) return "none";
  if (st.tests > 0) return "learning";
  return "new";
}

/**
 * 概念卡对话框：卡片信息、出现位置（按术语查全库）、连线建议与已有连线、删除。
 * 删除后由父组件关闭并刷新当前话题。
 */
export function ConceptCardDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conceptId: string;
}) {
  const { open, onOpenChange, conceptId } = props;
  const navigate = useNavigate();
  const key = `${open}:${conceptId}`;
  const [tick, setTick] = useState(0);
  const [extraTick, setExtraTick] = useState(0);
  const [detail, setDetail] = useState<DetailSnapshot | null>(null);
  const [extra, setExtra] = useState<ExtraSnapshot | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [unlinking, setUnlinking] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // 概念详情
  useEffect(() => {
    if (!open || !conceptId) return;
    let alive = true;
    const controller = new AbortController();
    const requestKey = key;
    getConcept(conceptId, { signal: controller.signal }).then(
      (data) => {
        if (!alive) return;
        setDetail({ key: requestKey, status: "ready", data, message: "" });
      },
      (error: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setDetail({ key: requestKey, status: "failed", data: null, message: apiErrorMessage(error) });
      },
    );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [open, conceptId, key, tick]);

  const current = detail && detail.key === key ? detail : null;
  const card = current?.status === "ready" ? current.data?.concept : undefined;
  const name = card?.name ?? "";

  // 出现位置与连线建议：拿到名字后再查
  useEffect(() => {
    if (!open || !conceptId || !name) return;
    let alive = true;
    const controller = new AbortController();
    const requestKey = key;
    const requestName = name;
    void (async () => {
      const [termResult, suggestResult] = await Promise.all([
        lookupTerm(requestName, { signal: controller.signal }).then(
          (res) => ({ ok: true as const, topics: res.topics ?? [] }),
          (error: unknown) => ({ ok: false as const, message: apiErrorMessage(error) }),
        ),
        suggestForConcept(conceptId, { signal: controller.signal }).then(
          (res) => ({ ok: true as const, suggestions: res.suggestions ?? [] }),
          (error: unknown) => ({ ok: false as const, message: apiErrorMessage(error) }),
        ),
      ]);
      if (!alive) return;
      setExtra({
        key: requestKey,
        termStatus: termResult.ok ? "ready" : "failed",
        topics: termResult.ok ? termResult.topics : [],
        termMessage: termResult.ok ? "" : termResult.message,
        suggestStatus: suggestResult.ok ? "ready" : "failed",
        suggestions: suggestResult.ok ? suggestResult.suggestions : [],
        suggestMessage: suggestResult.ok ? "" : suggestResult.message,
      });
    })();
    return () => {
      alive = false;
      controller.abort();
    };
  }, [open, conceptId, name, key, extraTick]);

  const extraNow = extra && extra.key === key ? extra : null;

  async function link(suggestion: ConceptSuggestion) {
    if (linking) return;
    setLinking(suggestion.id);
    setActionError(null);
    try {
      await linkConcepts({
        from: conceptId,
        to: suggestion.id,
        type: "related",
        origin: "suggest",
      });
      toast.success(`已连上「${suggestion.name}」`);
      setTick((n) => n + 1);
      setExtraTick((n) => n + 1);
    } catch (error) {
      setActionError(apiErrorMessage(error));
    } finally {
      setLinking(null);
    }
  }

  async function unlink(toId: string, toName: string) {
    if (unlinking) return;
    setUnlinking(toId);
    setActionError(null);
    try {
      await unlinkConcepts({ from: conceptId, to: toId });
      toast.success(`已断开与「${toName}」的连线`);
      setTick((n) => n + 1);
      setExtraTick((n) => n + 1);
    } catch (error) {
      setActionError(apiErrorMessage(error));
    } finally {
      setUnlinking(null);
    }
  }

  async function remove() {
    if (deleting) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteConcept({ id: conceptId });
      toast.success("已删除这张概念卡");
      setConfirmOpen(false);
      onOpenChange(false);
    } catch (error) {
      setActionError(apiErrorMessage(error));
      setConfirmOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  const linkedTargets = new Set((card?.links ?? []).map((l) => l.to));
  const suggestions = (extraNow?.suggestions ?? []).filter((s) => s.id !== conceptId && !linkedTargets.has(s.id));
  const topics = extraNow?.topics ?? [];
  const mastery = masteryOf(card);
  const generating = Boolean(card?.generating);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[calc(100dvh-3rem)] max-w-2xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle>{name || (current?.status === "failed" ? "概念卡" : "正在读取概念卡…")}</DialogTitle>
              {card ? <Badge variant={mastery}>{MASTERY_LABEL[mastery]}</Badge> : null}
              {generating ? <Badge variant="learning">生成中</Badge> : null}
            </div>
            <DialogDescription>
              {card?.oneLine || (card ? "这张卡还没有一句话解释。" : "单篇讲解里的概念沉淀成卡片，连起来就是体系。")}
            </DialogDescription>
          </DialogHeader>

          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pr-1">
            {!current ? (
              <div className="flex flex-col gap-2" aria-label="正在加载概念卡">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : current.status === "failed" ? (
              <Alert variant="destructive">
                <AlertTitle>概念卡没读出来</AlertTitle>
                <AlertDescription>
                  <span>{current.message}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => setTick((n) => n + 1)}>
                    重试
                  </Button>
                </AlertDescription>
              </Alert>
            ) : (
              <>
                {card?.aliases?.length ? (
                  <p className="text-xs text-muted-foreground">别名：{card.aliases.join("、")}</p>
                ) : null}
                {card?.systems?.length ? (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <span>所属体系：</span>
                    {card.systems.map((s) => (
                      <Badge key={s} variant="outline">
                        {s}
                      </Badge>
                    ))}
                  </div>
                ) : null}

                {card ? (
                  <dl className="grid grid-cols-2 gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs sm:grid-cols-4">
                    <div>
                      <dt className="text-muted-foreground">已读</dt>
                      <dd className="font-mono text-sm">{card.status?.read ?? 0}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">总页数</dt>
                      <dd className="font-mono text-sm">{card.status?.total ?? 0}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">测验次数</dt>
                      <dd className="font-mono text-sm">{card.status?.tests ?? 0}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">下次复习</dt>
                      <dd className="font-mono text-sm">
                        {card.status?.nextReviewAt
                          ? new Date(card.status.nextReviewAt * 1000).toLocaleDateString("zh-CN")
                          : "未排"}
                      </dd>
                    </div>
                  </dl>
                ) : null}

                <section className="flex flex-col gap-2">
                  <h3 className="text-xs font-medium tracking-wide text-muted-foreground">出现位置</h3>
                  {card?.topicId ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-fit"
                      onClick={() => {
                        onOpenChange(false);
                        navigate(`/topic/${encodeURIComponent(card.topicId)}`);
                      }}
                    >
                      打开所在话题
                    </Button>
                  ) : (
                    <p className="text-sm text-muted-foreground">这张卡还没有关联的话题。</p>
                  )}
                  {!extraNow ? (
                    <p className="text-sm text-muted-foreground">正在查它在各篇里的位置…</p>
                  ) : extraNow.termStatus === "failed" ? (
                    <p className="text-sm text-muted-foreground">{extraNow.termMessage}</p>
                  ) : topics.length ? (
                    <>
                      <p className="text-xs text-muted-foreground">这个概念出现在 {topics.length} 篇里</p>
                      <ul className="flex flex-col gap-1">
                        {topics.map((t) => (
                          <li key={`${t.id}-${t.page}`}>
                            <button
                              type="button"
                              className="flex w-full items-start gap-2 rounded-md border border-border px-2.5 py-1.5 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                              onClick={() => {
                                onOpenChange(false);
                                navigate(`/topic/${encodeURIComponent(t.id)}${t.page ? `?page=${t.page}` : ""}`);
                              }}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm">{t.title || t.id}</span>
                                {t.plain ? (
                                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">{t.plain}</span>
                                ) : null}
                              </span>
                              <span className="shrink-0 text-xs text-muted-foreground">
                                {t.page ? `第 ${t.page} 页` : "未单讲"}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">只在这篇里出现过。</p>
                  )}
                </section>

                <section className="flex flex-col gap-2">
                  <h3 className="text-xs font-medium tracking-wide text-muted-foreground">
                    连线建议
                    {suggestions.length ? ` · ${suggestions.length}` : ""}
                  </h3>
                  {!card?.links?.length ? (
                    <p className="text-xs text-muted-foreground">还没有连出去的线。</p>
                  ) : (
                    <ul className="flex flex-col gap-1">
                      {card.links.map((l, index) => {
                        const target = topics.find((t) => t.id === l.to);
                        const label = target?.title || l.to;
                        return (
                          <li
                            key={`${l.to}-${index}`}
                            className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-sm"
                          >
                            <Link2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span className="min-w-0 flex-1 truncate">{label}</span>
                            <Badge variant="outline">{LINK_TYPE_LABEL[l.type] ?? l.type}</Badge>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              disabled={unlinking !== null}
                              onClick={() => void unlink(l.to, label)}
                            >
                              {unlinking === l.to ? "断开中…" : "断开"}
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {!extraNow ? (
                    <p className="text-sm text-muted-foreground">正在找值得连的概念…</p>
                  ) : extraNow.suggestStatus === "failed" ? (
                    <p className="text-sm text-muted-foreground">{extraNow.suggestMessage}</p>
                  ) : suggestions.length === 0 ? (
                    <p className="text-xs text-muted-foreground">暂时没有新的连线建议。</p>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {suggestions.map((s) => (
                        <li
                          key={s.id}
                          className="flex items-start gap-2 rounded-md border border-border bg-card px-2.5 py-2 text-sm"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium">{s.name}</span>
                            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                              {s.why || s.oneLine}
                            </span>
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={linking !== null}
                            onClick={() => void link(s)}
                          >
                            {linking === s.id ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                            {linking === s.id ? "连接中…" : "连上"}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {actionError ? (
                  <Alert variant="destructive">
                    <AlertTitle>操作没有成功</AlertTitle>
                    <AlertDescription>{actionError}</AlertDescription>
                  </Alert>
                ) : null}
              </>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="ghost"
              className="mr-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={!card || deleting}
              onClick={() => setConfirmOpen(true)}
            >
              <Trash2 aria-hidden="true" />
              删除概念卡
            </Button>
            <Button onClick={() => onOpenChange(false)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除「{name || "这个概念"}」？</AlertDialogTitle>
            <AlertDialogDescription>
              删除只会移除这张概念卡，不会删除它对应的话题与笔记；指向它的连线会一并清掉。这一步不能撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                void remove();
              }}
            >
              {deleting ? "删除中…" : "删除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import "katex/dist/katex.min.css";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Loader2, Pencil, RotateCcw, Sparkles, Wand2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/sonner";
import { apiErrorMessage } from "@/lib/api/client";
import { expandTopic, restyleTopic } from "@/lib/api/explain";
import { getQuality } from "@/lib/api/quality";
import { renderMarkdown } from "@/lib/markdown";
import { cn } from "@/lib/utils";
import { RescheduleDialog } from "@/features/quiz/RescheduleDialog";
import { nowSeconds } from "@/lib/time";
import { useTopicStore } from "@/stores/topic";
import { useAskStore } from "@/features/ask/ask-store";
import { CheckpointPanel } from "./CheckpointPanel";
import { LectureDialog, RebuildDialog, ReportDialog } from "./LoopDialogs";
import type { QualityInfo, Turn } from "@/types/common";
import {
  EditDialog,
  EditsDialog,
  MetaDialog,
  RewriteDialog,
} from "./explain/ExplainDialogs";
import { readableError } from "./explain/readable-error";
import { QualityDialog } from "./explain/QualityDialog";
import "./explain/markdown.css";

const EMPTY_SOURCES: Array<{ id: string; title?: string }> = [];

const POLL_INTERVAL_MS = 3000;
const POLL_MAX = 20; // 20 次 × 3 秒 = 1 分钟
const TURN_LIMIT = 3;

function formatTurnDate(at: number | undefined): string {
  if (!at || !Number.isFinite(at)) return "";
  const date = new Date(at * 1000);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

interface QualityState {
  key: string;
  quality: QualityInfo | null | undefined;
  timedOut: boolean;
}

/** 滚动区是否还有内容在下面：用 RAF 启动检测，避免在 effect 里同步 setState */
function useOverflow<T extends HTMLElement>(): { ref: RefObject<T | null>; more: boolean } {
  const ref = useRef<T>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const hasMore = el.scrollHeight - el.clientHeight - el.scrollTop > 8;
      setMore((prev) => (prev === hasMore ? prev : hasMore));
    };
    const raf = window.requestAnimationFrame(update);
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      window.cancelAnimationFrame(raf);
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);
  return { ref, more };
}

function qualityBadgeText(quality: QualityInfo | null | undefined, timedOut: boolean): string | null {
  if (timedOut) return "核查超时";
  const status = quality?.status;
  if (!status || status === "off") return null;
  if (status === "pending") return "核查中";
  if (status === "pass") return "已核验";
  if (status === "revise") {
    const n = Array.isArray(quality?.issues) ? quality.issues.length : 0;
    return quality?.revised ? `已修订${n ? ` · ${n} 处` : ""}` : `待修订${n ? ` · ${n} 处` : ""}`;
  }
  if (status === "failed") return "核查失败";
  return "未核查";
}

function qualityBadgeVariant(
  quality: QualityInfo | null | undefined,
  timedOut: boolean,
): "mastered" | "learning" | "weak" | "none" {
  if (timedOut) return "weak";
  switch (quality?.status) {
    case "pass":
      return "mastered";
    case "revise":
      return quality.revised ? "mastered" : "learning";
    case "pending":
      return "learning";
    case "failed":
      return "weak";
    default:
      return "none";
  }
}

/** 追问时间线：Q1 / Q2 / Q3，点一条只看它的改动，再点取消 */
function TurnsTimeline({ turns }: { turns: Turn[] }) {
  const turnFocus = useTopicStore((state) => state.turnFocus);
  const onClickTurn = useTopicStore((state) => state.focusTurn);
  const [showAll, setShowAll] = useState(false);
  if (turns.length === 0) return null;
  const shown = showAll ? turns : turns.slice(0, TURN_LIMIT);
  const hidden = turns.length - shown.length;

  return (
    <section aria-labelledby="turns-heading" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="turns-heading" className="font-sans text-xs font-semibold tracking-wide text-muted-foreground">
          追问记录
        </h3>
        <span className="text-[11px] text-muted-foreground">
          {turns.length} 条 · 点一条只看它的改动
        </span>
      </div>
      <ol className="flex flex-col gap-1">
        {shown.map((turn, index) => {
          const active = turnFocus === turn.id;
          const pages = Array.isArray(turn.addedSteps) ? turn.addedSteps.length : 0;
          const when = formatTurnDate(turn.at);
          return (
            <li key={turn.id}>
              <button
                type="button"
                onClick={() => onClickTurn(turn.id)}
                aria-pressed={active}
                title={turn.q || ""}
                className={cn(
                  "flex w-full items-start gap-2 rounded-md border px-2 py-1.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary/50 bg-accent"
                    : "border-transparent hover:border-border hover:bg-accent/60",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 shrink-0 rounded-sm px-1 font-mono text-[11px] font-semibold",
                    active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  Q{index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-foreground">{turn.q || "（首问）"}</span>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    {pages ? `+${pages} 页` : turn.kind === "chat" ? "只给文字" : "初始讲解"}
                    {when ? ` · ${when}` : ""}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {hidden > 0 || showAll ? (
        <button
          type="button"
          onClick={() => setShowAll((prev) => !prev)}
          className="flex items-center justify-center gap-1 rounded-md py-1 text-xs text-brand outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown className={cn("size-3.5 transition-transform", showAll && "rotate-180")} aria-hidden="true" />
          {showAll ? "收起" : `还有 ${hidden} 条 · 展开`}
        </button>
      ) : null}
    </section>
  );
}

/**
 * 右侧讲解区：
 * 当前页标题 / 正文（Markdown + LaTeX）/ 要点、底部渐隐提示、闭环条（学 · 验 · 测 · 记 · 复）、
 * 工具条（编辑 / 润色 / 换个说法 / 修订记录 / 补详解 / 笔记 / 信息 / 自测 / 疑点）、
 * 质量核查徽章与轮询、追问时间线。
 */
export function ExplainPane(props: { topicId: string }) {
  const { topicId } = props;

  const status = useTopicStore((s) => s.status);
  const error = useTopicStore((s) => s.error);
  const spec = useTopicStore((s) => s.spec);
  const record = useTopicStore((s) => s.record);
  const step = useTopicStore((s) => s.step);
  const allMode = useTopicStore((s) => s.allMode);
  const turnFocusId = useTopicStore((s) => s.turnFocus);
  const refresh = useTopicStore((s) => s.refresh);
  const setQuizOpen = useTopicStore((s) => s.setQuizOpen);
  const setDoubtsOpen = useTopicStore((s) => s.setDoubtsOpen);
  const setNoteOpen = useTopicStore((s) => s.setNoteOpen);

  const { ref: scrollRef, more } = useOverflow<HTMLDivElement>();

  const [editOpen, setEditOpen] = useState(false);
  const [editsOpen, setEditsOpen] = useState(false);
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const [metaOpen, setMetaOpen] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [rebuildOpen, setRebuildOpen] = useState(false);
  const [lectureOpen, setLectureOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [busy, setBusy] = useState<"restyle" | "expand" | null>(null);
  const navigate = useNavigate();
  const setAskDraft = useAskStore((s) => s.setDraft);

  // 换话题 / 换页时重置对话框：在渲染期调整，避免 effect 里同步 setState

  const steps = spec?.steps ?? [];
  const pageCount = steps.length;
  const safeStep = pageCount > 0 ? Math.max(0, Math.min(pageCount - 1, step)) : 0;
  const current = allMode ? null : steps[safeStep];
  const detail = current?.detail ?? "";
  const sources = useTopicStore(
    (s) => (s.record?.sources as Array<{ id: string; title?: string }> | undefined) ?? EMPTY_SOURCES,
  );
  const anchor = current?.anchor;
  const anchorSource = anchor ? sources.find((x) => x.id === anchor.sourceId) : undefined;
  const points = Array.isArray(current?.points) ? current.points : [];
  const missingDetail = !detail.trim();
  const anyMissingDetail = steps.some((item) => !item?.detail?.trim());
  const turns = Array.isArray(record?.turns) ? record.turns : [];
  const questions = spec?.quiz ?? [];
  const reviews = record?.reviews ?? [];
  const doubts = record?.doubts ?? [];
  const openDoubts = doubts.filter((d) => d.status === "open" || d.status === "investigating").length;
  const rawNext = spec?.nextQuestions;
  const nextQuestions = (Array.isArray(rawNext) ? rawNext : [])
    .map((q) => String(q ?? "").trim())
    .filter((q) => q !== "")
    .slice(0, 3);

  // 质量核查：本地覆盖记录里的值，轮询结果写这里
  const recordQuality = record?.quality;
  const qualityKey = `${topicId}:${recordQuality?.status ?? ""}:${recordQuality?.at ?? ""}`;
  const [qualityState, setQualityState] = useState<QualityState>({
    key: "",
    quality: recordQuality,
    timedOut: false,
  });
  if (qualityState.key !== qualityKey) {
    setQualityState({ key: qualityKey, quality: recordQuality, timedOut: false });
  }
  const quality = qualityState.quality;

  // 核查中：每 3 秒轮询一次，最多 1 分钟；超时显示「核查超时」并停止
  const qualityStatus = quality?.status ?? "";
  const qualityTimedOut = qualityState.timedOut;
  useEffect(() => {
    if (!topicId || qualityStatus !== "pending" || qualityTimedOut) return;
    let cancelled = false;
    let count = 0;
    let timer = 0;
    const tick = () => {
      if (cancelled) return;
      count += 1;
      getQuality(topicId).then(
        (res) => {
          if (cancelled) return;
          const next = res.quality ?? {};
          if (next.status && next.status !== "pending") {
            setQualityState((prev) =>
              prev.key === qualityKey ? { ...prev, quality: next, timedOut: false } : prev,
            );
            return;
          }
          if (count >= POLL_MAX) {
            setQualityState((prev) => (prev.key === qualityKey ? { ...prev, timedOut: true } : prev));
            return;
          }
          timer = window.setTimeout(tick, POLL_INTERVAL_MS);
        },
        () => {
          if (cancelled) return;
          if (count >= POLL_MAX) {
            setQualityState((prev) => (prev.key === qualityKey ? { ...prev, timedOut: true } : prev));
            return;
          }
          timer = window.setTimeout(tick, POLL_INTERVAL_MS);
        },
      );
    };
    timer = window.setTimeout(tick, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [topicId, qualityStatus, qualityTimedOut, qualityKey]);

  const viewKey = `${topicId}:${safeStep}:${allMode}:${turnFocusId ?? ""}`;
  const [lastViewKey, setLastViewKey] = useState(viewKey);
  if (lastViewKey !== viewKey) {
    setLastViewKey(viewKey);
    setEditOpen(false);
    setEditsOpen(false);
    setRewriteOpen(false);
    setMetaOpen(false);
    setRescheduleOpen(false);
  }
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: 0 });
  }, [viewKey, scrollRef]);

  const scrollToTop = useCallback(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, [scrollRef]);

  const refreshSafely = useCallback(() => {
    function attempt() {
      refresh().catch((err: unknown) => {
        toast.error(apiErrorMessage(err), { action: { label: "重试", onClick: attempt } });
      });
    }
    attempt();
  }, [refresh]);

  const runRestyle = useCallback(async () => {
    if (!topicId || busy) return;
    async function attempt(): Promise<void> {
      setBusy("restyle");
      try {
        const res = await restyleTopic(topicId);
        if (res.ok && res.changed) {
          toast.success("已润色", {
            description: res.spec ? undefined : "正文按更自然的说法重写了一遍",
          });
          refreshSafely();
        } else if (res.ok && res.changed === false) {
          toast.success("本来就没有 AI 腔");
        } else {
          toast.error(("message" in res && res.message) || "润色失败");
        }
      } catch (err) {
        toast.error(readableError(err), { action: { label: "重试", onClick: () => void attempt() } });
      } finally {
        setBusy(null);
      }
    }
    await attempt();
  }, [topicId, busy, refreshSafely]);

  const runExpand = useCallback(async () => {
    if (!topicId || busy) return;
    async function attempt(): Promise<void> {
      setBusy("expand");
      try {
        const res = await expandTopic(topicId);
        toast.success("已补齐", { description: `${res.steps} 页详解、${res.quiz} 道自测题` });
        refreshSafely();
      } catch (err) {
        toast.error(readableError(err), { action: { label: "重试", onClick: () => void attempt() } });
      } finally {
        setBusy(null);
      }
    }
    await attempt();
  }, [topicId, busy, refreshSafely]);

  const badgeText = qualityBadgeText(quality, qualityTimedOut);
  const qualityChip = qualityTimedOut
    ? "核查超时"
    : quality?.status === "pass"
      ? "已核验"
      : quality?.status === "revise"
        ? quality.revised
          ? "已修订"
          : "待修订"
        : quality?.status === "pending"
          ? "核查中"
          : quality?.status === "failed"
            ? "核查失败"
            : "未核查";

  const withDetailCount = steps.filter((item) => item?.detail?.trim()).length;
  const answered = Math.min(reviews.length, questions.length);
  const now = nowSeconds();
  const nextReviewAt = typeof record?.nextReviewAt === "number" ? record.nextReviewAt : 0;

  // 闭环条五步：学 / 验 / 测 / 记 / 复
  const loopChips = [
      {
        key: "学",
        action: "study" as const,
        text: `读 ${withDetailCount}/${pageCount}`,
        done: pageCount > 0 && withDetailCount === pageCount,
        todo: pageCount === 0 || withDetailCount < pageCount,
        title: "回到本页正文最上面；缺详解时先补详解",
      },
      {
        key: "验",
        action: "quality" as const,
        text: qualityChip,
        done: quality?.status === "pass" || quality?.status === "revise",
        todo: quality?.status === "failed" || qualityTimedOut,
        title: "查看质量核查的分数与问题",
      },
      {
        key: "测",
        action: "quiz" as const,
        text: questions.length ? `已答 ${answered}/${questions.length}` : "无题",
        done: questions.length > 0 && answered >= questions.length,
        todo: questions.length > 0 && answered < questions.length,
        title: "开始自测",
      },
      {
        key: "记",
        action: "note" as const,
        text: record?.myNote ? "有我的理解" : "还没写",
        done: Boolean(record?.myNote),
        todo: !record?.myNote,
        title: "打开笔记，写下我的理解",
      },
      {
        key: "复",
        action: "review" as const,
        text:
          nextReviewAt <= 0
            ? "未排"
            : nextReviewAt <= now
              ? "今天该复习"
              : `${Math.ceil((nextReviewAt - now) / 86400)} 天后复习`,
        done: nextReviewAt > now,
        todo: nextReviewAt <= 0 || nextReviewAt <= now,
        title: "复习安排与改期",
      },
    ];

  if (status === "idle") {
    return (
      <div className="flex flex-col gap-2 p-4">
        <p className="text-sm text-muted-foreground">选一个话题，这里会显示每一页的详细讲解。</p>
      </div>
    );
  }

  if (status === "loading") {
    return (
      <div className="flex flex-col gap-3 p-4" aria-label="正在加载讲解">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex flex-col items-start gap-3 p-4">
        <Alert variant="destructive">
          <AlertTitle>讲解没有加载出来</AlertTitle>
          <AlertDescription>{error || "出了点问题，稍后再试"}</AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-tour="explain">
      {/* 页头：页码与质量核查徽章 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono text-xs text-muted-foreground">
            {allMode ? "全图" : pageCount > 0 ? `第 ${safeStep + 1} / ${pageCount} 页` : "—"}
          </span>
          {current?.editedBy === "user" ? (
            <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
              你手改过
            </Badge>
          ) : null}
        </div>
        {badgeText ? (
          <button
            type="button"
            onClick={() => setQualityOpen(true)}
            title="查看质量核查详情"
            className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Badge variant={qualityBadgeVariant(quality, qualityTimedOut)} className="cursor-pointer">
              {badgeText}
            </Badge>
          </button>
        ) : null}
      </div>

      {/* 正文滚动区 */}
      <div className="relative min-h-0 flex-1">
        <div ref={scrollRef} className="h-full overflow-y-auto px-4 py-3" id="explain-scroll">
          {allMode ? (
            <div className="flex flex-col gap-2">
              <h2 className="text-base leading-snug">{spec?.summary || "全图"}</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                这是完整结构。点「下一步」回到逐页讲解。
              </p>
            </div>
          ) : current ? (
            <article key={`${topicId}:${safeStep}`} className="page-fade flex flex-col gap-2">
              <h2 className="text-base leading-snug">
                {current.caption || `第 ${safeStep + 1} 页`}
              </h2>
              {missingDetail ? (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  这一页没有详细讲解。点「补详解」让模型按现有骨架补写，结构不会变。
                </p>
              ) : (
                <div
                  className="md"
                  // 内容先经 marked，再由 DOMPurify 净化，公式由本地 KaTeX 渲染
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(detail) }}
                />
              )}
              {current.editedBy === "user" ? (
                <p className="text-xs text-muted-foreground">这一页你手改过。</p>
              ) : null}
              {points.length > 0 ? (
                <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-sm leading-relaxed">
                  {points.map((point, index) => (
                    <li key={`${index}-${point}`} className="marker:text-muted-foreground">
                      {point}
                    </li>
                  ))}
                </ul>
              ) : null}
              {anchor ? (
                <div className="mt-1 flex flex-col gap-0.5 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1.5 text-xs leading-relaxed">
                  <span>
                    <span className="text-muted-foreground">
                      出处 · {anchorSource?.title || anchor.sourceId || "资料"}：
                    </span>
                    「{anchor.quote}」
                  </span>
                  <span className={anchor.verified ? "text-brand" : "text-destructive"}>
                    {anchor.verified
                      ? "✓ 已核对为资料原文"
                      : `未在资料中找到${anchor.reason ? `（${anchor.reason}）` : ""}`}
                  </span>
                  {anchor.relevance && anchor.relevance !== "support" ? (
                    <span className="text-destructive">
                      {anchor.relevance === "unsupported" ? "引用不支持本页论述" : "引用与本页论述关联较弱"}
                      {anchor.relevanceNote ? `（${anchor.relevanceNote}）` : ""}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </article>
          ) : (
            <p className="text-sm text-muted-foreground">这篇还没有分页讲解。</p>
          )}

          {!allMode && current ? (
            <CheckpointPanel key={`${topicId}:${safeStep}`} topicId={topicId} page={safeStep} />
          ) : null}

          {!allMode && current && nextQuestions.length > 0 ? (
            <section aria-label="接着问" className="mt-3 flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">接着问</h3>
              <div className="flex flex-wrap gap-1.5">
                {nextQuestions.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setAskDraft(q);
                      navigate("/");
                    }}
                    className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          <div className="mt-4 flex flex-col gap-3">
            <TurnsTimeline turns={turns} />
          </div>
        </div>
        {/* 底部渐隐：还有内容没滚完时提示 */}
        {more ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-card to-transparent"
          />
        ) : null}
      </div>

      {/* 闭环条：学 / 验 / 测 / 记 / 复 */}
      <div className="flex flex-wrap gap-1.5 border-t border-border px-4 py-2" aria-label="学习闭环" data-tour="loop-bar">
        {loopChips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            onClick={() => {
              if (chip.action === "study") {
                if (anyMissingDetail && !busy) {
                  void runExpand();
                  return;
                }
                scrollToTop();
              } else if (chip.action === "quality") {
                setQualityOpen(true);
              } else if (chip.action === "quiz") {
                setQuizOpen(true);
              } else if (chip.action === "note") {
                setNoteOpen(true);
              } else {
                setRescheduleOpen(true);
              }
            }}
            title={chip.title}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              chip.done
                ? "border-primary/40 bg-accent text-brand"
                : chip.todo
                  ? "border-dashed border-border text-muted-foreground hover:bg-accent/60"
                  : "border-border text-muted-foreground hover:bg-accent/60",
            )}
          >
            <span className="font-semibold">{chip.key}</span>
            <span className="max-w-28 truncate">{chip.text}</span>
          </button>
        ))}
      </div>

      {/* 工具条 */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-4 py-2.5">
        <Button variant="outline" size="sm" onClick={() => setEditOpen(true)} disabled={allMode || !current}>
          <Pencil aria-hidden="true" />
          编辑
        </Button>
        <Button variant="outline" size="sm" onClick={() => void runRestyle()} disabled={busy !== null}>
          {busy === "restyle" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Wand2 aria-hidden="true" />}
          {busy === "restyle" ? "润色中…" : "润色"}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setRewriteOpen(true)} disabled={allMode || !current || busy !== null}>
          <Sparkles aria-hidden="true" />
          换个说法
        </Button>
        <Button variant="outline" size="sm" onClick={() => setEditsOpen(true)}>
          <RotateCcw aria-hidden="true" />
          修订记录
        </Button>
        {anyMissingDetail || missingDetail ? (
          <Button variant="outline" size="sm" onClick={() => void runExpand()} disabled={busy !== null}>
            {busy === "expand" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {busy === "expand" ? "补写中…" : "补详解"}
          </Button>
        ) : null}
        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
        <Button variant="outline" size="sm" data-tour="quiz-button" onClick={() => setQuizOpen(true)}>
          自测
        </Button>
        <Button variant="outline" size="sm" data-tour="doubt-button" onClick={() => setDoubtsOpen(true)}>
          疑点
          {openDoubts > 0 ? (
            <span className="rounded-full bg-destructive px-1.5 font-mono text-[10px] text-destructive-foreground">
              {openDoubts}
            </span>
          ) : null}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setNoteOpen(true)}>
          笔记
        </Button>
        <Button variant="outline" size="sm" onClick={() => setRebuildOpen(true)} disabled={allMode || !current}>
          重建
        </Button>
        <Button variant="outline" size="sm" onClick={() => setLectureOpen(true)}>
          讲一遍
        </Button>
        <Button variant="outline" size="sm" onClick={() => setMetaOpen(true)}>
          信息
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setReportOpen(true)}>
          报告问题
        </Button>
      </div>

      {/* 对话框 */}
      <EditDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        topicId={topicId}
        index={safeStep}
        initial={detail}
        onSaved={() => refreshSafely()}
      />
      <EditsDialog
        open={editsOpen}
        onOpenChange={setEditsOpen}
        topicId={topicId}
        onRolledBack={() => refreshSafely()}
      />
      <RewriteDialog
        open={rewriteOpen}
        onOpenChange={setRewriteOpen}
        topicId={topicId}
        page={safeStep}
        onDone={() => refreshSafely()}
      />
      <MetaDialog
        open={metaOpen}
        onOpenChange={setMetaOpen}
        topicId={topicId}
        title={spec?.title || record?.question || ""}
        tags={Array.isArray(record?.tags) ? record.tags : (spec?.tags ?? [])}
        onSaved={() => refreshSafely()}
      />
      <RescheduleDialog
        open={rescheduleOpen}
        onOpenChange={setRescheduleOpen}
        topicId={topicId}
        onScheduled={() => refreshSafely()}
      />
      <QualityDialog
        open={qualityOpen}
        onOpenChange={setQualityOpen}
        quality={quality}
        timedOut={qualityTimedOut}
      />
      {rebuildOpen ? (
        <RebuildDialog
          open
          onOpenChange={setRebuildOpen}
          topicId={topicId}
          pages={steps.map((item) => ({ caption: item?.caption ?? "" }))}
          onJump={(page) => useTopicStore.getState().goToStep(page)}
          onDone={() => refreshSafely()}
        />
      ) : null}
      {lectureOpen ? (
        <LectureDialog open onOpenChange={setLectureOpen} topicId={topicId} onDone={() => refreshSafely()} />
      ) : null}
      {reportOpen ? (
        <ReportDialog open onOpenChange={setReportOpen} topicId={topicId} page={safeStep} />
      ) : null}
    </div>
  );
}

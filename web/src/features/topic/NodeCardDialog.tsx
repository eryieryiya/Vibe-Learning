import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiErrorMessage } from "@/lib/api/client";
import { listConcepts } from "@/lib/api/concepts";
import { getNodeNote } from "@/lib/api/explain";
import { lookupTerm } from "@/lib/api/search";
import { toArr } from "@/lib/layout";
import { useTopicStore } from "@/stores/topic";
import type { TermTopic } from "@/types/search";

/**
 * 节点卡：点图上的节点打开。
 * - 定义与「在这张图里的角色」：节点自带注释就直接用，没有就现问模型（POST /api/node）；
 * - 出现位置：本篇里第一次讲到它的那一页，以及它在别的篇里的位置（GET /api/term/{label}）；
 * - 概念卡：按名字找到对应的概念卡后交给 ConceptCardDialog。
 * 状态来自 useTopicStore（nodeCardId），关闭时只清 nodeCardId。
 */

type NoteStatus = "loading" | "ready" | "failed";
interface NoteSnapshot {
  key: string;
  status: NoteStatus;
  message: string;
}

interface OccurrenceSnapshot {
  key: string;
  termStatus: "loading" | "ready" | "failed";
  topics: TermTopic[];
  termMessage: string;
  conceptStatus: "loading" | "ready" | "failed";
  conceptId: string | null;
  conceptMessage: string;
}

export function NodeCardDialog() {
  const navigate = useNavigate();
  const nodeId = useTopicStore((state) => state.nodeCardId);
  const topicId = useTopicStore((state) => state.topicId);
  const spec = useTopicStore((state) => state.spec);
  const turns = useTopicStore((state) => state.record?.turns);
  const closeNodeCard = useTopicStore((state) => state.closeNodeCard);
  const openConceptCard = useTopicStore((state) => state.openConceptCard);
  const goToStep = useTopicStore((state) => state.goToStep);
  const setNodeNote = useTopicStore((state) => state.setNodeNote);

  const open = nodeId !== null;
  const node = useMemo(
    () => (nodeId ? ((spec?.nodes ?? []).find((n) => n.id === nodeId) ?? null) : null),
    [spec, nodeId],
  );
  const label = node?.label ?? "";
  const note = node?.note;

  const [retry, setRetry] = useState(0);
  const [noteSnap, setNoteSnap] = useState<NoteSnapshot | null>(null);
  const [occurrenceSnap, setOccurrenceSnap] = useState<OccurrenceSnapshot | null>(null);

  // 本篇里第一次讲到它的那一页
  const page = useMemo(() => {
    if (!nodeId) return -1;
    return (spec?.steps ?? []).findIndex((st) => toArr(st.focus).includes(nodeId));
  }, [spec, nodeId]);
  const pageCaption = page >= 0 ? spec?.steps?.[page]?.caption || "" : "";
  const fromTurn = node?.origin ? (turns ?? []).findIndex((t) => t.id === node.origin) : -1;

  const noteKey = `${topicId ?? ""}:${nodeId ?? ""}:${note ? "has" : "need"}:${retry}`;
  const noteStatus: NoteStatus = note
    ? "ready"
    : noteSnap && noteSnap.key === noteKey
      ? noteSnap.status
      : "loading";
  const noteMessage = noteSnap && noteSnap.key === noteKey ? noteSnap.message : "";

  // 模型注释：节点自带就直接用，没有才去问
  useEffect(() => {
    if (!open || !topicId || !nodeId || note) return;
    const key = `${topicId}:${nodeId}:need:${retry}`;
    let ignore = false;
    const controller = new AbortController();
    void (async () => {
      try {
        const result = await getNodeNote({ id: topicId, nodeId }, { signal: controller.signal });
        if (ignore) return;
        const fresh = result.ok ? result.node?.note : undefined;
        if (result.ok && fresh) {
          setNodeNote(nodeId, fresh);
          setNoteSnap({ key, status: "ready", message: "" });
        } else {
          setNoteSnap({
            key,
            status: "failed",
            message: result.ok ? "没写出来" : result.message || "没写出来",
          });
        }
      } catch (error) {
        if (ignore || controller.signal.aborted) return;
        setNoteSnap({ key, status: "failed", message: apiErrorMessage(error) });
      }
    })();
    return () => {
      ignore = true;
      controller.abort();
    };
  }, [open, topicId, nodeId, note, setNodeNote, retry]);

  // 出现位置与概念卡：打开节点卡时一起查
  const occKey = `${topicId ?? ""}:${label}`;
  useEffect(() => {
    if (!open || !label) return;
    const key = `${topicId ?? ""}:${label}`;
    let ignore = false;
    const controller = new AbortController();
    void (async () => {
      const [termResult, conceptResult] = await Promise.all([
        lookupTerm(label, { signal: controller.signal }).then(
          (data) => ({ ok: true as const, topics: data.topics ?? [] }),
          (error: unknown) => ({ ok: false as const, message: apiErrorMessage(error) }),
        ),
        listConcepts({ signal: controller.signal }).then(
          (data) => ({ ok: true as const, concepts: data.concepts ?? [] }),
          (error: unknown) => ({ ok: false as const, message: apiErrorMessage(error) }),
        ),
      ]);
      if (ignore) return;

      if (conceptResult.ok) {
        const lower = label.trim().toLowerCase();
        const matched = conceptResult.concepts.filter(
          (c) => c.name.trim().toLowerCase() === lower,
        );
        const own = matched.find((c) => c.topicId === topicId) ?? matched[0];
        setOccurrenceSnap({
          key,
          termStatus: termResult.ok ? "ready" : "failed",
          topics: termResult.ok ? termResult.topics : [],
          termMessage: termResult.ok ? "" : termResult.message,
          conceptStatus: "ready",
          conceptId: own?.id ?? null,
          conceptMessage: "",
        });
      } else {
        setOccurrenceSnap({
          key,
          termStatus: termResult.ok ? "ready" : "failed",
          topics: termResult.ok ? termResult.topics : [],
          termMessage: termResult.ok ? "" : termResult.message,
          conceptStatus: "failed",
          conceptId: null,
          conceptMessage: conceptResult.message,
        });
      }
    })();
    return () => {
      ignore = true;
      controller.abort();
    };
  }, [open, label, topicId]);

  const occReady = occurrenceSnap && occurrenceSnap.key === occKey ? occurrenceSnap : null;
  const occStatus = occReady ? occReady.termStatus : "loading";
  const occMessage = occReady ? occReady.termMessage : "";
  const topics = occReady?.topics ?? [];
  const conceptStatus = occReady ? occReady.conceptStatus : "loading";
  const conceptId = occReady?.conceptId ?? null;
  const others = topics.filter((t) => t.id !== topicId);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) closeNodeCard();
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{label ? `「${label}」` : "节点"}</DialogTitle>
          <DialogDescription>
            {node?.plain || "这个节点没有给大白话解释。"}
            {fromTurn >= 0 ? `（来自第 ${fromTurn + 1} 问）` : ""}
          </DialogDescription>
        </DialogHeader>

        <section className="flex flex-col gap-1">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground">定义</h3>
          {note ? (
            <p className="text-sm leading-relaxed">{note.define}</p>
          ) : noteStatus === "failed" ? (
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>{noteMessage}</span>
              <Button
                variant="link"
                size="sm"
                className="h-auto p-0"
                onClick={() => setRetry((n) => n + 1)}
              >
                重试
              </Button>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">正在写这个节点的定义…</p>
          )}
        </section>

        <section className="flex flex-col gap-1">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground">在这张图里的角色</h3>
          {note ? (
            <p className="text-sm leading-relaxed">{note.role}</p>
          ) : noteStatus === "failed" ? (
            <p className="text-sm text-muted-foreground">—</p>
          ) : (
            <p className="text-sm text-muted-foreground">…</p>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground">出现位置</h3>
          <p className="text-sm text-muted-foreground">
            {page >= 0
              ? `本篇第 ${page + 1} 页${pageCaption ? ` · ${pageCaption}` : ""}`
              : "在这张图里没有被单独讲到"}
          </p>
          {occStatus === "loading" ? (
            <p className="text-sm text-muted-foreground">正在查它在别的篇里的位置…</p>
          ) : occStatus === "failed" ? (
            <p className="text-sm text-muted-foreground">{occMessage}</p>
          ) : others.length ? (
            <ul className="flex flex-col gap-1">
              {others.map((t) => (
                <li key={`${t.id}-${t.page}`}>
                  <button
                    type="button"
                    className="flex w-full items-baseline gap-2 rounded-md border border-border px-2.5 py-1.5 text-left text-sm transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      closeNodeCard();
                      navigate(`/topic/${encodeURIComponent(t.id)}${t.page ? `?page=${t.page}` : ""}`);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{t.title || t.id}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {t.page ? `第 ${t.page} 页` : "未单讲"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">只在这篇里出现过。</p>
          )}
        </section>

        <DialogFooter>
          {page >= 0 ? (
            <Button
              variant="outline"
              onClick={() => {
                goToStep(page);
                closeNodeCard();
              }}
            >
              跳到那页
            </Button>
          ) : null}
          <Button
            variant="outline"
            disabled={!conceptId}
            title={conceptId ? undefined : "还没有这个概念的概念卡"}
            onClick={() => {
              if (conceptId) openConceptCard(conceptId);
            }}
          >
            {conceptStatus === "loading" ? "找概念卡…" : "打开概念卡"}
          </Button>
          <Button onClick={closeNodeCard}>好</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

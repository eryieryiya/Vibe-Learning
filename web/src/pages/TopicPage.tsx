import { useCallback, useEffect, useRef } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { Workbench } from "@/components/shell/Workbench";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { DoubtsDialog } from "@/features/doubts/DoubtsDialog";
import { ConceptCardDialog } from "@/features/notes/ConceptCardDialog";
import { NoteDialog } from "@/features/notes/NoteDialog";
import { QuizDialog } from "@/features/quiz/QuizDialog";
import { AskRail } from "@/features/topic/AskRail";
import { CanvasStage } from "@/features/topic/CanvasStage";
import { ExplainPane } from "@/features/topic/ExplainPane";
import { NodeCardDialog } from "@/features/topic/NodeCardDialog";
import { createTourSampleTopic, TOUR_SAMPLE_ID } from "@/features/tour/sampleTopic";
import { useTopicShortcuts } from "@/features/topic/useTopicShortcuts";
import { apiErrorMessage } from "@/lib/api/client";
import { useTopicStore } from "@/stores/topic";

/** ?page=N：从 1 开始的整数；空、0、负数、小数、非数字都算非法，直接忽略 */
function parsePage(raw: string | null): number | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!/^[1-9]\d*$/.test(text)) return null;
  const page = Number(text);
  return Number.isSafeInteger(page) ? page : null;
}

/**
 * 话题工作台：左栏提问与追问列表、中间画布、右侧讲解。
 * 专注模式（按 F）只留画布，Esc 退出。
 */
export default function TopicPage() {
  const { id } = useParams<{ id: string }>();
  const topicId = id ?? null;
  const [searchParams] = useSearchParams();
  const pageParam = searchParams.get("page");

  const status = useTopicStore((state) => state.status);
  const record = useTopicStore((state) => state.record);
  const focusMode = useTopicStore((state) => state.focusMode);
  const conceptCardId = useTopicStore((state) => state.conceptCardId);
  const quizOpen = useTopicStore((state) => state.quizOpen);
  const doubtsOpen = useTopicStore((state) => state.doubtsOpen);
  const noteOpen = useTopicStore((state) => state.noteOpen);
  const load = useTopicStore((state) => state.load);
  const loadSample = useTopicStore((state) => state.loadSample);
  const reset = useTopicStore((state) => state.reset);
  const refresh = useTopicStore((state) => state.refresh);
  const setFocusMode = useTopicStore((state) => state.setFocusMode);
  const closeConceptCard = useTopicStore((state) => state.closeConceptCard);
  const setQuizOpen = useTopicStore((state) => state.setQuizOpen);
  const setDoubtsOpen = useTopicStore((state) => state.setDoubtsOpen);
  const setNoteOpen = useTopicStore((state) => state.setNoteOpen);

  useTopicShortcuts();

  // 流式生成中：骨架已落盘，正文逐页写入；每 1.5 秒拉一次直到 generating 变 false
  useEffect(() => {
    if (record?.generating !== true) return;
    const timer = window.setInterval(() => {
      refresh().catch(() => {
        // 单次失败忽略，下一轮再试
      });
    }, 1500);
    return () => window.clearInterval(timer);
  }, [record?.generating, refresh]);

  // 换话题：重置视图状态并拉记录；向导示例话题走本地数据
  useEffect(() => {
    if (!topicId) {
      reset();
      return;
    }
    if (topicId === TOUR_SAMPLE_ID) {
      loadSample(createTourSampleTopic());
      return;
    }
    void load(topicId);
  }, [topicId, load, loadSample, reset]);

  // ?page=N：搜索结果与命令面板直接跳到指定页；同一个话题的同一个参数只生效一次
  const appliedPage = useRef<string | null>(null);
  useEffect(() => {
    if (!topicId || status !== "ready") return;
    const key = `${topicId}?${pageParam ?? ""}`;
    if (appliedPage.current === key) return;
    appliedPage.current = key;
    const page = parsePage(pageParam);
    if (page === null) return;
    const pages = useTopicStore.getState().spec?.steps?.length ?? 0;
    if (page > pages) return;
    useTopicStore.getState().goToStep(page - 1);
  }, [topicId, pageParam, status]);

  // 自测、疑点、笔记、概念卡都会改动话题记录：关掉对话框后重新拉一次
  const refreshWithToast = useCallback(() => {
    function attempt(): void {
      refresh().catch((error: unknown) => {
        toast.error(apiErrorMessage(error), { action: { label: "重试", onClick: attempt } });
      });
    }
    attempt();
  }, [refresh]);

  const dialogs = (
    <>
      <NodeCardDialog />
      <ConceptCardDialog
        open={conceptCardId !== null}
        conceptId={conceptCardId ?? ""}
        onOpenChange={(open) => {
          if (open) return;
          closeConceptCard();
          refreshWithToast();
        }}
      />
      <QuizDialog
        open={quizOpen}
        topicId={topicId ?? ""}
        onOpenChange={(open) => {
          setQuizOpen(open);
          if (!open) refreshWithToast();
        }}
      />
      <DoubtsDialog
        open={doubtsOpen}
        topicId={topicId ?? ""}
        onOpenChange={(open) => {
          setDoubtsOpen(open);
          if (!open) refreshWithToast();
        }}
      />
      <NoteDialog
        open={noteOpen}
        topicId={topicId ?? ""}
        onOpenChange={(open) => {
          setNoteOpen(open);
          if (!open) refreshWithToast();
        }}
      />
    </>
  );

  if (focusMode) {
    return (
      <>
        <div className="page-fade flex h-full min-h-0 flex-col">
          <CanvasStage />
        </div>
        <Button
          variant="outline"
          size="sm"
          className="fixed right-6 bottom-6 z-50 shadow-popover"
          onClick={() => setFocusMode(false)}
        >
          退出专注
          <kbd className="font-mono text-[11px] text-muted-foreground">Esc</kbd>
        </Button>
        {dialogs}
      </>
    );
  }

  return (
    <>
      <Workbench
        className="page-fade"
        left={<AskRail topicId={topicId} />}
        right={<ExplainPane topicId={topicId ?? ""} />}
      >
        <CanvasStage />
      </Workbench>
      {dialogs}
    </>
  );
}

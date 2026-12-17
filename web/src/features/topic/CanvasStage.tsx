import { useMemo, useState } from "react";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiErrorMessage } from "@/lib/api/client";
import { buildCanvasModel, captionOf, pageLabel } from "@/lib/layout";
import { useTopicStore } from "@/stores/topic";
import type { CanvasView } from "@/types/topic";
import { CanvasSvg } from "./CanvasSvg";
import { CanvasToolbar, type ExportKind } from "./CanvasToolbar";
import { exportLongPngFile, exportPngFile, exportSvgFile } from "./export";
import { useEntering } from "./useEntering";

/**
 * 画布栏：标题、工具条、SVG、当前页一句话。
 * 状态全部来自 useTopicStore；这里只负责把 spec + 视图状态变成模型并画出来。
 */
export function CanvasStage() {
  const topicId = useTopicStore((state) => state.topicId);
  const spec = useTopicStore((state) => state.spec);
  const record = useTopicStore((state) => state.record);
  const status = useTopicStore((state) => state.status);
  const error = useTopicStore((state) => state.error);
  const step = useTopicStore((state) => state.step);
  const allMode = useTopicStore((state) => state.allMode);
  const turnFocus = useTopicStore((state) => state.turnFocus);
  const openNodeCard = useTopicStore((state) => state.openNodeCard);
  const load = useTopicStore((state) => state.load);
  const [busy, setBusy] = useState<ExportKind | null>(null);

  const view: CanvasView = useMemo(() => ({ step, allMode, turnFocus }), [step, allMode, turnFocus]);
  const model = useMemo(() => (spec ? buildCanvasModel(spec, view) : null), [spec, view]);
  const entering = useEntering(model, spec, view);

  const title = spec?.title || record?.question || "";
  const summary = spec?.summary || record?.question || "";
  const caption = spec ? captionOf(spec, view) : "";
  const label = pageLabel(view, model?.pages ?? 0);

  async function runExport(kind: ExportKind): Promise<void> {
    if (!spec || busy) return;
    setBusy(kind);
    try {
      const name =
        kind === "png"
          ? await exportPngFile(spec, view, title)
          : kind === "svg"
            ? exportSvgFile(spec, view, title)
            : await exportLongPngFile(spec, title);
      toast.success("已导出", { description: name });
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (status === "loading" || status === "idle") {
    return (
      <div className="flex h-full min-h-0 flex-col gap-3 p-4">
        <Skeleton className="h-7 w-2/5" />
        <Skeleton className="h-4 w-3/5" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="min-h-[380px] flex-1 rounded-lg" />
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex h-full min-h-0 flex-col items-start justify-center gap-3 p-6">
        <h1 className="text-xl">这篇没能打开</h1>
        <p className="text-sm text-muted-foreground">{error || "出了点问题，稍后再试"}</p>
        {topicId ? (
          <Button variant="outline" size="sm" onClick={() => void load(topicId)}>
            重试
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4" data-tour="canvas">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="text-xl leading-snug">{title}</h1>
        {summary && summary !== title ? (
          <p className="max-w-[78ch] text-sm leading-relaxed text-muted-foreground">{summary}</p>
        ) : null}
      </header>

      <CanvasToolbar busy={busy} onExport={(kind) => void runExport(kind)} />

      <div className="relative min-h-[380px] flex-1 overflow-hidden rounded-lg border border-border bg-card p-2 wide:min-h-0">
        {model && model.nodes.length > 0 ? (
          <CanvasSvg
            model={model}
            entering={entering}
            onNodeClick={openNodeCard}
            title={title ? `${title} · ${label}` : label}
          />
        ) : (
          <div className="grid h-full place-items-center px-6 text-center text-sm text-muted-foreground">
            这篇还没有画出图来。
          </div>
        )}
      </div>

      <div className="flex items-start gap-3 rounded-md bg-accent px-3 py-2 text-sm">
        <span className="shrink-0 font-medium text-brand">{label}</span>
        {/* 翻页时这一句淡入 */}
        <span key={`${step}-${allMode}-${turnFocus ?? ""}`} className="min-w-0 flex-1 animate-fade">
          {caption}
        </span>
      </div>
    </div>
  );
}

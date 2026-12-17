import { ChevronLeft, ChevronRight, Download, Maximize2, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { pageLabel } from "@/lib/layout";
import { selectPages, useTopicStore } from "@/stores/topic";
import type { SpecStep } from "@/types/common";

export type ExportKind = "png" | "svg" | "long";

/** 没有 spec 时给一个固定引用：选择器不能每次都返回新数组 */
const NO_STEPS: SpecStep[] = [];

/**
 * 画布工具条：翻页、页点、全图、专注、导出。
 * 翻页与专注的键盘快捷键在 useTopicShortcuts 里（PageUp / PageDown / F / Esc）。
 */
export function CanvasToolbar({
  busy,
  onExport,
}: {
  busy: ExportKind | null;
  onExport: (kind: ExportKind) => void;
}) {
  const pages = useTopicStore(selectPages);
  const step = useTopicStore((state) => state.step);
  const allMode = useTopicStore((state) => state.allMode);
  const focusMode = useTopicStore((state) => state.focusMode);
  const captions = useTopicStore((state) => state.spec?.steps ?? NO_STEPS);
  const prevStep = useTopicStore((state) => state.prevStep);
  const nextStep = useTopicStore((state) => state.nextStep);
  const goToStep = useTopicStore((state) => state.goToStep);
  const toggleAllMode = useTopicStore((state) => state.toggleAllMode);
  const toggleFocusMode = useTopicStore((state) => state.toggleFocusMode);

  const atStart = step <= 0;
  const atEnd = step >= pages - 1;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          size="sm"
          onClick={prevStep}
          disabled={pages === 0 || atStart}
          aria-label="上一页"
        >
          <ChevronLeft aria-hidden="true" />
          上一步
        </Button>
        <span className="min-w-24 px-1 text-center text-sm text-muted-foreground" aria-live="polite">
          {pageLabel({ step, allMode, turnFocus: null }, pages)}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={nextStep}
          disabled={pages === 0 || atEnd}
          aria-label="下一页"
        >
          下一步
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>

      {pages > 1 ? (
        <div className="flex items-center gap-1.5 px-1" role="group" aria-label="页码">
          {Array.from({ length: pages }, (_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => goToStep(i)}
              title={captions[i]?.caption || `第 ${i + 1} 页`}
              aria-label={`跳到第 ${i + 1} 页`}
              aria-current={!allMode && i === step ? "page" : undefined}
              className="size-[7px] rounded-full bg-border transition-transform outline-none hover:scale-125 focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-brand"
            />
          ))}
        </div>
      ) : null}

      <div className="ml-auto flex items-center gap-1">
        <Button
          variant="outline"
          size="sm"
          onClick={toggleAllMode}
          aria-pressed={allMode}
          className={allMode ? "bg-accent text-accent-foreground" : undefined}
        >
          全图
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={toggleFocusMode}
          aria-pressed={focusMode}
          aria-label={focusMode ? "退出专注模式" : "进入专注模式"}
        >
          {focusMode ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
          {focusMode ? "退出专注" : "专注"}
          <kbd className="font-mono text-[11px] text-muted-foreground">F</kbd>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={busy !== null} aria-label="导出">
              <Download aria-hidden="true" />
              {busy ? "导出中…" : "导出"}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onExport("png")}>存 PNG（2 倍）</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onExport("svg")}>存 SVG（矢量）</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onExport("long")}>存长图（竖拼全篇）</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

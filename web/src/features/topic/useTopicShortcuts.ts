import { useEffect } from "react";
import { useTopicStore } from "@/stores/topic";

/**
 * 话题页的键盘快捷键（画布拥有，讲解区与提问区不要再注册同一组键）：
 * - PageDown / PageUp：下一页 / 上一页；
 * - F：进出专注模式（只留画布）；
 * - Esc：退出专注模式。
 * 正在输入（输入框、文本域、可编辑区）、有对话框开着、或带 Ctrl / Alt / Meta 时一律不响应。
 */
export function useTopicShortcuts(): void {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      // 有对话框（含命令面板）开着：Esc 先归对话框，其余按键也不该翻页
      if (document.querySelector('[role="dialog"]')) return;

      const state = useTopicStore.getState();

      if (event.key === "Escape") {
        if (!state.focusMode) return;
        event.preventDefault();
        state.setFocusMode(false);
        return;
      }

      if (state.status !== "ready" || !state.spec) return;

      if (event.key === "PageDown") {
        event.preventDefault();
        state.nextStep();
        return;
      }
      if (event.key === "PageUp") {
        event.preventDefault();
        state.prevStep();
        return;
      }
      if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        state.toggleFocusMode();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

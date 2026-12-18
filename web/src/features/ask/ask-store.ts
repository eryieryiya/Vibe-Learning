import { create } from "zustand";
import { toast } from "@/components/ui/sonner";
import { askNew, isAskNew } from "@/lib/api/ask";
import { apiErrorMessage, isApiError, type ApiErrorKind } from "@/lib/api/client";

/** 「画新的」输入框的 DOM id：命令面板的「去提问」靠它聚焦 */
export const ASK_INPUT_ID = "ask-input";

export interface AskFailure {
  message: string;
  kind: ApiErrorKind | "unknown";
  code: string;
}

export interface AskState {
  draft: string;
  status: "idle" | "generating" | "error";
  startedAt: number;
  failure: AskFailure | null;
  /** 我已知道什么（锚点，最多 6 个） */
  knowns: string[];
  /** 我最卡哪一步 */
  stuck: string;
  /** 最近一次开出的新话题；seq 变化时由挂载中的输入框负责跳转 */
  created: { id: string; seq: number } | null;
  setDraft: (draft: string) => void;
  toggleKnown: (name: string) => void;
  setStuck: (stuck: string) => void;
  submit: () => void;
  /** 跳转完成后标记已处理，避免重新挂载时又跳一次 */
  ackCreated: (seq: number) => void;
}

/**
 * 生成状态放在模块级：离开首页去浏览别的页面再回来时仍在生成中，输入与失败原因也不丢。
 * 失败时保留用户输入与原因，可一键重试。
 */
export const useAskStore = create<AskState>()((set, get) => ({
  draft: "",
  status: "idle",
  startedAt: 0,
  failure: null,
  knowns: [],
  stuck: "",
  created: null,
  setDraft: (draft) => set({ draft }),
  toggleKnown: (name) =>
    set((state) => {
      const has = state.knowns.includes(name);
      if (has) return { knowns: state.knowns.filter((k) => k !== name) };
      if (state.knowns.length >= 6) return {};
      return { knowns: [...state.knowns, name] };
    }),
  setStuck: (stuck) => set({ stuck }),
  submit: () => {
    const { draft, status, created } = get();
    const question = draft.trim();
    if (question === "" || status === "generating") return;
    const { knowns, stuck } = get();
    set({ status: "generating", startedAt: Date.now(), failure: null });
    askNew(question, { knowns, stuck }).then(
      (response) => {
        if (!isAskNew(response)) {
          const message =
            "message" in response && response.message ? response.message : "没有开出新话题";
          set({ status: "error", failure: { message, kind: "http", code: response.kind } });
          return;
        }
        set({
          status: "idle",
          draft: "",
          knowns: [],
          stuck: "",
          failure: null,
          created: { id: response.id, seq: (created?.seq ?? 0) + 1 },
        });
        const warnings = Array.isArray(response.warnings) ? response.warnings : [];
        if (warnings.length > 0) {
          toast.success("已开新的一篇", { description: `已自动修正：${warnings.join("；")}` });
        }
      },
      (error: unknown) => {
        set({
          status: "error",
          failure: {
            message: apiErrorMessage(error),
            kind: isApiError(error) ? error.kind : "unknown",
            code: isApiError(error) ? error.code : "",
          },
        });
      },
    );
  },
  ackCreated: (seq) => {
    const { created } = get();
    if (created && created.seq === seq) set({ created: null });
  },
}));

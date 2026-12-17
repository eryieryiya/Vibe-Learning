import { create } from "zustand";
import { apiErrorMessage } from "@/lib/api/client";
import { getTopic } from "@/lib/api/topics";
import type { NodeNote, TopicRecord, TopicSpec } from "@/types/common";

/**
 * 当前话题的状态：记录、spec、当前页、全图开关、追问焦点、专注模式，以及画布上的几个对话框。
 *
 * 归属：
 * - 画布（Task 4）负责 step / allMode / turnFocus / focusMode 与节点卡、概念卡入口；
 * - 讲解区（Task 5）读 step / spec，写 step（goToStep）；
 * - 提问与追问（Task 6）读 record，写 setRecord + goToStep + focusTurn；
 * - 自测 / 疑点 / 笔记（Task 7-9）通过 setQuizOpen / setDoubtsOpen / setNoteOpen 打开对话框，
 *   关闭时由页面调用 refresh() 重新拉记录。
 */

export type TopicStatus = "idle" | "loading" | "ready" | "error";

interface TopicState {
  topicId: string | null;
  record: TopicRecord | null;
  spec: TopicSpec | null;
  status: TopicStatus;
  /** 加载失败的原因（refresh 失败不写这里，由调用方提示） */
  error: string | null;
  /** 页下标，从 0 开始 */
  step: number;
  allMode: boolean;
  /** 追问焦点：只看某一问带来的改动 */
  turnFocus: string | null;
  /** 专注模式：只留画布 */
  focusMode: boolean;

  /** 节点卡里正在看的节点 id */
  nodeCardId: string | null;
  /** 概念卡对话框要看的概念 id */
  conceptCardId: string | null;
  quizOpen: boolean;
  doubtsOpen: boolean;
  noteOpen: boolean;

  /** 打开一篇话题：重置视图状态并拉记录；失败写 error，不抛 */
  load: (id: string) => Promise<void>;
  /** 加载前端内置的离线示例话题（向导用）：同步写入记录，不请求后端 */
  loadSample: (record: TopicRecord) => void;
  /** 重新拉当前话题（对话框关闭后用）：保留页码与开关；失败抛给调用方提示 */
  refresh: () => Promise<void>;
  /** 直接替换记录（追问补丁回来后用）：页码夹回范围内 */
  setRecord: (record: TopicRecord) => void;
  /** 翻到某一页：夹在范围内，并退出全图（与旧版按钮、页点一致） */
  goToStep: (step: number) => void;
  nextStep: () => void;
  prevStep: () => void;
  setAllMode: (on: boolean) => void;
  toggleAllMode: () => void;
  setTurnFocus: (turnId: string | null) => void;
  /** 点追问时间线上的一条：再点一次取消；打开时跳到那一问新增的第一页 */
  focusTurn: (turnId: string) => void;
  /** 进专注模式时先给全图（与旧版一致）；退出时保留当前的全图开关 */
  setFocusMode: (on: boolean) => void;
  toggleFocusMode: () => void;
  openNodeCard: (nodeId: string) => void;
  closeNodeCard: () => void;
  openConceptCard: (conceptId: string) => void;
  closeConceptCard: () => void;
  setQuizOpen: (open: boolean) => void;
  setDoubtsOpen: (open: boolean) => void;
  setNoteOpen: (open: boolean) => void;
  /** 节点注释回来后写回本地记录，节点卡再打开不用重新问模型 */
  setNodeNote: (nodeId: string, note: NodeNote) => void;
  reset: () => void;
}

const initial = {
  topicId: null as string | null,
  record: null as TopicRecord | null,
  spec: null as TopicSpec | null,
  status: "idle" as TopicStatus,
  error: null as string | null,
  step: 0,
  allMode: false,
  turnFocus: null as string | null,
  focusMode: false,
  nodeCardId: null as string | null,
  conceptCardId: null as string | null,
  quizOpen: false,
  doubtsOpen: false,
  noteOpen: false,
};

/** 每次请求发一个令牌：晚到的旧响应直接丢掉 */
let token = 0;

function pagesOf(spec: TopicSpec | null): number {
  return spec?.steps?.length ?? 0;
}

function clampStep(step: number, pages: number): number {
  if (pages <= 0) return 0;
  return Math.max(0, Math.min(pages - 1, Math.floor(step) || 0));
}

export const useTopicStore = create<TopicState>()((set, get) => ({
  ...initial,

  load: async (id) => {
    const mine = ++token;
    set({
      ...initial,
      topicId: id,
      status: "loading",
    });
    try {
      const record = await getTopic(id);
      if (mine !== token) return;
      set({
        record,
        spec: record.spec ?? null,
        status: "ready",
        step: 0,
        allMode: false,
        turnFocus: null,
      });
    } catch (error) {
      if (mine !== token) return;
      set({ status: "error", error: apiErrorMessage(error) });
    }
  },

  loadSample: (record) => {
    token++;
    set({
      ...initial,
      topicId: record.id,
      record,
      spec: record.spec ?? null,
      status: "ready",
    });
  },

  refresh: async () => {
    const { topicId } = get();
    if (!topicId) return;
    const mine = ++token;
    const record = await getTopic(topicId);
    if (mine !== token) return;
    const spec = record.spec ?? null;
    set({
      record,
      spec,
      status: "ready",
      error: null,
      step: clampStep(get().step, pagesOf(spec)),
    });
  },

  setRecord: (record) => {
    const spec = record.spec ?? null;
    set({
      topicId: record.id,
      record,
      spec,
      status: "ready",
      error: null,
      step: clampStep(get().step, pagesOf(spec)),
    });
  },

  goToStep: (step) => {
    set({ step: clampStep(step, pagesOf(get().spec)), allMode: false });
  },

  nextStep: () => {
    const pages = pagesOf(get().spec);
    set({ step: clampStep(get().step + 1, pages), allMode: false });
  },

  prevStep: () => {
    set({ step: clampStep(get().step - 1, pagesOf(get().spec)), allMode: false });
  },

  setAllMode: (on) => set({ allMode: on }),

  toggleAllMode: () => set({ allMode: !get().allMode }),

  setTurnFocus: (turnId) => set({ turnFocus: turnId }),

  focusTurn: (turnId) => {
    const state = get();
    if (state.turnFocus === turnId) {
      set({ turnFocus: null });
      return;
    }
    const turn = (state.record?.turns ?? []).find((t) => t.id === turnId);
    const first = turn?.addedSteps?.[0];
    if (first !== undefined) {
      set({ turnFocus: turnId, step: clampStep(first, pagesOf(state.spec)), allMode: false });
    } else {
      set({ turnFocus: turnId });
    }
  },

  setFocusMode: (on) => {
    if (on) set({ focusMode: true, allMode: true });
    else set({ focusMode: false });
  },

  toggleFocusMode: () => get().setFocusMode(!get().focusMode),

  openNodeCard: (nodeId) => set({ nodeCardId: nodeId }),

  closeNodeCard: () => set({ nodeCardId: null }),

  openConceptCard: (conceptId) => set({ conceptCardId: conceptId }),

  closeConceptCard: () => set({ conceptCardId: null }),

  setQuizOpen: (open) => set({ quizOpen: open }),

  setDoubtsOpen: (open) => set({ doubtsOpen: open }),

  setNoteOpen: (open) => set({ noteOpen: open }),

  setNodeNote: (nodeId, note) => {
    const { spec, record } = get();
    if (!spec) return;
    const nodes = (spec.nodes ?? []).map((n) => (n.id === nodeId ? { ...n, note } : n));
    const nextSpec: TopicSpec = { ...spec, nodes };
    set({ spec: nextSpec, record: record ? { ...record, spec: nextSpec } : record });
  },

  reset: () => {
    token++;
    set({ ...initial });
  },
}));

/** 当前话题的页数 */
export const selectPages = (state: TopicState): number => pagesOf(state.spec);

/** 文件名与标题栏用的名字：优先 spec.title，其次原始问题 */
export const selectTopicTitle = (state: TopicState): string =>
  state.spec?.title || state.record?.question || "";

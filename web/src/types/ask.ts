import type { QualityInfo, TopicSpec, Turn } from "@/types/common";

/** 提问、追问与澄清 */

/** mode 留空时由后端按前缀意图判断；带 topicId 且 mode 不为 new 就走追问 */
export interface AskRequest {
  question: string;
  topicId?: string;
  mode?: "new" | "follow" | "";
  /** 我已知道什么（锚点） */
  knowns?: string[];
  /** 我最卡哪一步 */
  stuck?: string;
  /** 参考资料 id（最多 3 个） */
  sourceIds?: string[];
}

/** 新话题 */
export interface AskNewResponse {
  id: string;
  conceptId: string;
  spec: TopicSpec;
  warnings: string[];
  attempts: number;
}

/** 追问补丁合并结果 */
export interface AskPatchInfo {
  addedNodes: string[];
  addedEdges: number;
  addedSteps: number[];
  updatedNodes: string[];
  updatedSteps: number[];
  warnings: string[];
  edits: Array<{ stepIndex: number; before: string; after: string; reason: string }>;
}

export interface AskPatchResponse {
  kind: "patch";
  id: string;
  turnId: string;
  spec: TopicSpec;
  turns: Turn[];
  quality?: QualityInfo | null;
  info: AskPatchInfo;
  note: string;
  mode: string;
  elapsed: number;
}

/** 追问只给了文字回答 */
export interface AskChatResponse {
  kind: "chat";
  id: string;
  turnId: string;
  answer: string;
  note: string;
  mode: string;
  elapsed: number;
}

/** 追问越界 / 改动过大 / 模型失败：结构不变 */
export interface AskRejectedResponse {
  kind: "out_of_scope" | "too_big" | "error";
  id: string;
  message: string;
  mode: string;
  elapsed: number;
}

export type AskResponse = AskNewResponse | AskPatchResponse | AskChatResponse | AskRejectedResponse;

export interface ClarifyRequest {
  question: string;
}

export interface ClarifyQuestion {
  q: string;
  options: string[];
}

export interface ClarifyResponse {
  ok: true;
  questions: ClarifyQuestion[];
  /** 模型不可用时降级：空列表 + degraded */
  degraded?: boolean;
}

import type { EditEntry, SpecNode, TopicSpec } from "@/types/common";

/** 讲解区：手改、回滚、修订记录、换个说法、补详解、润色、节点注释 */

export interface EditStepRequest {
  id: string;
  /** 页下标，从 0 开始 */
  index: number;
  detail: string;
}

export interface EditStepResponse {
  ok: true;
  changed: boolean;
  editedAt?: number;
}

export interface RollbackRequest {
  id: string;
  index: number;
}

export interface RollbackResponse {
  ok: true;
  restored: string;
}

export interface EditsResponse {
  edits: EditEntry[];
}

export type RewriteStyle = "simpler" | "example" | "analogy";

export interface RewriteRequest {
  id: string;
  /** 页下标，从 0 开始 */
  page: number;
  style: RewriteStyle;
}

export type RewriteResponse =
  | { ok: true; page: number; detail: string }
  | { ok: false; message: string };

export interface ExpandRequest {
  id: string;
}

export interface ExpandResponse {
  ok: true;
  steps: number;
  quiz: number;
  id: string;
}

export interface RestyleRequest {
  id: string;
}

export type RestyleResponse =
  | { ok: true; changed: boolean; before: number; after: number; spec?: TopicSpec }
  | { ok: false; message: string };

export interface NodeNoteRequest {
  id: string;
  nodeId: string;
}

export type NodeNoteResponse =
  | { ok: true; node: SpecNode; cached: boolean }
  | { ok: false; message: string };

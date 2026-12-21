import { apiPost } from "./client";

/** 学习顾问：只读 tool-calling 循环 + 提案确认（/api/agent/plan、/api/agent/apply） */

export interface AgentStep {
  tool: string;
  args?: Record<string, unknown>;
  result: string;
}

export interface AgentSlot {
  id?: string;
  weekday: number;
  time: string;
  minutes: number;
}

export interface AgentProposal {
  action: string;
  title: string;
  slots?: AgentSlot[];
}

export interface AgentPlanResponse {
  answer: string;
  steps: AgentStep[];
  proposals?: AgentProposal[];
  elapsedMs: number;
  model: string;
  error?: string;
  message?: string;
}

export function planAgent(goal: string): Promise<AgentPlanResponse> {
  return apiPost<AgentPlanResponse>("/api/agent/plan", { goal });
}

export function applyAgentSlots(slots: AgentSlot[]): Promise<{ ok: boolean; slots: AgentSlot[] }> {
  return apiPost<{ ok: boolean; slots: AgentSlot[] }>("/api/agent/apply", { action: "set_slots", slots });
}

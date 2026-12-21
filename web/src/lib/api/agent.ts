import { apiPost } from "./client";

/** 学习顾问：只读 tool-calling 循环（/api/agent/plan） */

export interface AgentStep {
  tool: string;
  args?: Record<string, unknown>;
  result: string;
}

export interface AgentPlanResponse {
  answer: string;
  steps: AgentStep[];
  elapsedMs: number;
  model: string;
  error?: string;
  message?: string;
}

export function planAgent(goal: string): Promise<AgentPlanResponse> {
  return apiPost<AgentPlanResponse>("/api/agent/plan", { goal });
}

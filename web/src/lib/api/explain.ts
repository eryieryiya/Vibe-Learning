import { apiGet, apiPost, type RequestOptions } from "@/lib/api/client";
import type {
  EditStepRequest,
  EditStepResponse,
  EditsResponse,
  ExpandResponse,
  NodeNoteRequest,
  NodeNoteResponse,
  RestyleResponse,
  RewriteRequest,
  RewriteResponse,
  RollbackRequest,
  RollbackResponse,
} from "@/types/explain";

/** POST /api/edit：手改某页正文，写进修订记录 */
export function editStep(body: EditStepRequest, options?: RequestOptions): Promise<EditStepResponse> {
  return apiPost<EditStepResponse>("/api/edit", body, options);
}

/** POST /api/rollback：某页回到上一版 */
export function rollbackStep(
  body: RollbackRequest,
  options?: RequestOptions,
): Promise<RollbackResponse> {
  return apiPost<RollbackResponse>("/api/rollback", body, options);
}

/** GET /api/edits/{id}：修订记录 */
export function listEdits(id: string, options?: RequestOptions): Promise<EditsResponse> {
  return apiGet<EditsResponse>(`/api/edits/${encodeURIComponent(id)}`, options);
}

/** POST /api/rewrite：这一页换个说法（simpler / example / analogy） */
export function rewriteStep(
  body: RewriteRequest,
  options?: RequestOptions,
): Promise<RewriteResponse> {
  return apiPost<RewriteResponse>("/api/rewrite", body, options);
}

/** POST /api/expand：补逐页详解与自测题；失败时后端返回 200 + error: expand_failed（抛 ApiError） */
export function expandTopic(id: string, options?: RequestOptions): Promise<ExpandResponse> {
  return apiPost<ExpandResponse>("/api/expand", { id }, options);
}

/** POST /api/restyle：按「活人感」规则重写正文，结构不动 */
export function restyleTopic(id: string, options?: RequestOptions): Promise<RestyleResponse> {
  return apiPost<RestyleResponse>("/api/restyle", { id }, options);
}

/** POST /api/node：节点注释（已有注释时直接返回 cached: true） */
export function getNodeNote(
  body: NodeNoteRequest,
  options?: RequestOptions,
): Promise<NodeNoteResponse> {
  return apiPost<NodeNoteResponse>("/api/node", body, options);
}

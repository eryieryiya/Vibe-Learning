import { apiGet, apiPost, type RequestOptions } from "@/lib/api/client";
import type { OkResponse } from "@/types/common";
import type {
  ConceptDeleteRequest,
  ConceptDetailResponse,
  ConceptLinkRequest,
  ConceptLinkResponse,
  ConceptListResponse,
  ConceptPairsResponse,
  ConceptSuggestResponse,
  ConceptUnlinkRequest,
  ConceptUnlinkResponse,
} from "@/types/concepts";

/** GET /api/concepts：概念卡列表（话题已删的孤儿卡不进列表） */
export function listConcepts(options?: RequestOptions): Promise<ConceptListResponse> {
  return apiGet<ConceptListResponse>("/api/concepts", options);
}

/** GET /api/concept/{id}：概念卡 + 它指向的话题摘要 */
export function getConcept(id: string, options?: RequestOptions): Promise<ConceptDetailResponse> {
  return apiGet<ConceptDetailResponse>(`/api/concept/${encodeURIComponent(id)}`, options);
}

/** POST /api/concept/link：给 from 加一条到 to 的连线（type 默认 related） */
export function linkConcepts(
  body: ConceptLinkRequest,
  options?: RequestOptions,
): Promise<ConceptLinkResponse> {
  return apiPost<ConceptLinkResponse>("/api/concept/link", body, options);
}

/** POST /api/concept/unlink：删掉 from 到 to 的连线 */
export function unlinkConcepts(
  body: ConceptUnlinkRequest,
  options?: RequestOptions,
): Promise<ConceptUnlinkResponse> {
  return apiPost<ConceptUnlinkResponse>("/api/concept/unlink", body, options);
}

/** GET /api/concept/suggest?id=：给某张卡推荐还没连的概念 */
export function suggestForConcept(
  id: string,
  options?: RequestOptions,
): Promise<ConceptSuggestResponse> {
  return apiGet<ConceptSuggestResponse>("/api/concept/suggest", {
    ...options,
    query: { ...options?.query, id },
  });
}

/** GET /api/concept/suggest：不给 id 时返回全库配对建议 */
export function suggestConceptPairs(options?: RequestOptions): Promise<ConceptPairsResponse> {
  return apiGet<ConceptPairsResponse>("/api/concept/suggest", options);
}

/** POST /api/concept/delete：删除概念卡 */
export function deleteConcept(
  body: ConceptDeleteRequest,
  options?: RequestOptions,
): Promise<OkResponse> {
  return apiPost<OkResponse>("/api/concept/delete", body, options);
}

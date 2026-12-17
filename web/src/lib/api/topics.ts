import { apiGet, apiPost, type RequestOptions } from "@/lib/api/client";
import type { TopicRecord } from "@/types/common";
import type {
  DeleteTopicResponse,
  SetTagsRequest,
  SetTagsResponse,
  TopicIdResponse,
  TopicListResponse,
  TopicMetaRequest,
  TopicMetaResponse,
  TrashListResponse,
} from "@/types/topics";

/** GET /api/topics：全部话题，按文件名倒序 */
export function listTopics(options?: RequestOptions): Promise<TopicListResponse> {
  return apiGet<TopicListResponse>("/api/topics", options);
}

/** GET /api/topic/{id}：话题原始记录（含 spec、turns、edits、reviews、doubts…） */
export function getTopic(id: string, options?: RequestOptions): Promise<TopicRecord> {
  return apiGet<TopicRecord>(`/api/topic/${encodeURIComponent(id)}`, options);
}

/** POST /api/topic/meta：改标题与标签（title、tags 至少给一个） */
export function updateTopicMeta(
  body: TopicMetaRequest,
  options?: RequestOptions,
): Promise<TopicMetaResponse> {
  return apiPost<TopicMetaResponse>("/api/topic/meta", body, options);
}

/** POST /api/tags：整体覆盖写标签 */
export function setTags(body: SetTagsRequest, options?: RequestOptions): Promise<SetTagsResponse> {
  return apiPost<SetTagsResponse>("/api/tags", body, options);
}

/** POST /api/delete：话题进回收站（连带清概念卡、课程回链、笔记） */
export function deleteTopic(id: string, options?: RequestOptions): Promise<DeleteTopicResponse> {
  return apiPost<DeleteTopicResponse>("/api/delete", { id }, options);
}

/** POST /api/restore：从回收站恢复 */
export function restoreTopic(id: string, options?: RequestOptions): Promise<TopicIdResponse> {
  return apiPost<TopicIdResponse>("/api/restore", { id }, options);
}

/** POST /api/purge：彻底删除 */
export function purgeTopic(id: string, options?: RequestOptions): Promise<TopicIdResponse> {
  return apiPost<TopicIdResponse>("/api/purge", { id }, options);
}

/** GET /api/trash：回收站列表 */
export function listTrash(options?: RequestOptions): Promise<TrashListResponse> {
  return apiGet<TrashListResponse>("/api/trash", options);
}

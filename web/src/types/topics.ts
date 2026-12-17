/** 话题列表、详情、改标题标签、删除与回收站 */

export interface TopicListItem {
  id: string;
  question: string;
  title: string;
  steps: number;
  tags: string[];
  quality: string | null;
  due: boolean;
  reviews: number;
  createdAt: number;
}

export interface TopicListResponse {
  topics: TopicListItem[];
  total: number;
}

/** POST /api/topic/meta：title 与 tags 至少给一个 */
export interface TopicMetaRequest {
  id: string;
  title?: string;
  tags?: string[] | string;
}

export interface TopicMetaResponse {
  ok: true;
  title: string;
  tags: string[];
}

/** POST /api/tags：整体覆盖写标签（最多 8 个，每个 12 字） */
export interface SetTagsRequest {
  id: string;
  tags: string[];
}

export interface SetTagsResponse {
  ok: true;
  tags: string[];
}

export interface DeleteTopicResponse {
  ok: true;
  id: string;
  title: string;
  trash: string;
}

export interface TrashItem {
  id: string;
  title: string;
  deletedAt: number;
}

export interface TrashListResponse {
  items: TrashItem[];
}

export interface TopicIdResponse {
  ok: true;
  id: string;
}

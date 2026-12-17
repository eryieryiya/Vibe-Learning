import { apiGet, apiPost, type RequestOptions } from "@/lib/api/client";
import type { OkResponse } from "@/types/common";
import type {
  CourseCreateRequest,
  CourseCreateResponse,
  CourseLearnRequest,
  CourseLearnResponse,
  CourseLinkRequest,
  CourseListResponse,
  CourseResponse,
  UnlinkRequest,
} from "@/types/courses";

/** GET /api/courses：体系列表 */
export function listCourses(options?: RequestOptions): Promise<CourseListResponse> {
  return apiGet<CourseListResponse>("/api/courses", options);
}

/** GET /api/course/{id}：体系详情（节点带 mastery，顶部给 next 建议下一步） */
export function getCourse(id: string, options?: RequestOptions): Promise<CourseResponse> {
  return apiGet<CourseResponse>(`/api/course/${encodeURIComponent(id)}`, options);
}

/** POST /api/course：建课（模型给概念依赖图）；失败时返回 {ok: false, message} */
export function createCourse(
  body: CourseCreateRequest,
  options?: RequestOptions,
): Promise<CourseCreateResponse> {
  return apiPost<CourseCreateResponse>("/api/course", body, options);
}

/**
 * POST /api/course/learn：学一个未学节点。
 * 节点已有话题时直接回链（created: false）；正在生成时后端返回 409 + error: busy，
 * 模型不可用时返回 200 + error: upstream_unavailable（抛 ApiError）。
 */
export function learnCourseNode(
  body: CourseLearnRequest,
  options?: RequestOptions,
): Promise<CourseLearnResponse> {
  return apiPost<CourseLearnResponse>("/api/course/learn", body, options);
}

/** POST /api/course/link：把已有话题绑定到体系节点 */
export function linkTopicToCourse(
  body: CourseLinkRequest,
  options?: RequestOptions,
): Promise<OkResponse> {
  return apiPost<OkResponse>("/api/course/link", body, options);
}

/** POST /api/unlink：把话题从体系里摘出来 */
export function unlinkTopicFromCourse(
  body: UnlinkRequest,
  options?: RequestOptions,
): Promise<OkResponse> {
  return apiPost<OkResponse>("/api/unlink", body, options);
}

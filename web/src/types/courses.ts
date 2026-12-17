import type { Mastery, TopicSpec } from "@/types/common";

/** 体系（课程）：列表、详情、建课、学一个节点、绑定与解绑 */

export interface CourseListItem {
  id: string;
  title: string;
  summary: string;
  learned: number;
  total: number;
  createdAt: number;
}

export interface CourseListResponse {
  courses: CourseListItem[];
}

export interface CourseNode {
  id: string;
  label: string;
  plain: string;
  deps: string[];
  topicId: string | null;
  rank?: number;
  mastery: Mastery;
  generating?: boolean;
}

export interface CourseEdge {
  from: string;
  to: string;
  label: string;
}

export interface CourseView {
  id: string;
  title: string;
  nodes: CourseNode[];
  edges: CourseEdge[];
  learned: number;
  total: number;
  summary?: string;
  goal?: string;
  createdAt?: number;
  /** 建议下一步：前置都已学的未学节点 */
  next: CourseNode | null;
}

export interface CourseResponse {
  course: CourseView;
}

export interface CourseCreateRequest {
  title: string;
  goal?: string;
}

export type CourseCreateResponse = { ok: true; course: CourseView } | { ok: false; message: string };

export interface CourseLearnRequest {
  courseId: string;
  nodeId: string;
}

export interface CourseLearnResponse {
  ok: true;
  topicId: string;
  /** false 表示节点已有话题，直接回链 */
  created: boolean;
  spec: TopicSpec;
  warnings?: string[];
  attempts?: number;
}

export interface CourseLinkRequest {
  courseId: string;
  nodeId: string;
  topicId: string;
}

export interface UnlinkRequest {
  topicId: string;
}

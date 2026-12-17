import type { ReviewEntry, TopicSpec } from "@/types/common";

/** 概念卡：列表、详情、连线、建议、删除 */

export type ConceptLinkType = "prereq" | "part_of" | "related";

export interface ConceptLink {
  to: string;
  type: ConceptLinkType | string;
  confidence: number;
  origin: string;
}

export interface ConceptStatus {
  read: number;
  total: number;
  tests: number;
  lastTested: number;
  nextReviewAt: number;
  mastered: boolean;
}

export interface ConceptCard {
  id: string;
  name: string;
  aliases: string[];
  oneLine: string;
  topicId: string;
  systems: string[];
  links: ConceptLink[];
  sources: unknown[];
  status: ConceptStatus;
  origin?: { question: string; at: number };
  createdAt: number;
  generating?: boolean;
  [key: string]: unknown;
}

export interface ConceptListItem {
  id: string;
  name: string;
  oneLine: string;
  topicId: string;
  systems: string[];
  links: ConceptLink[];
  status: ConceptStatus;
  generating: boolean;
  leech: boolean;
  createdAt: number;
}

export interface ConceptListResponse {
  concepts: ConceptListItem[];
}

export interface ConceptDetailResponse {
  concept: ConceptCard;
  topic: {
    id: string | null;
    spec: TopicSpec | null;
    reviews: ReviewEntry[];
    nextReviewAt: number | null;
    intervalDays: number | null;
  };
}

export interface ConceptLinkRequest {
  from: string;
  to: string;
  type?: ConceptLinkType;
  confidence?: number;
  origin?: string;
}

export interface ConceptLinkResponse {
  ok: true;
  concept: ConceptCard;
}

export interface ConceptUnlinkRequest {
  from: string;
  to: string;
}

export interface ConceptUnlinkResponse {
  ok: true;
  removed: number;
}

export interface ConceptDeleteRequest {
  id: string;
}

export interface ConceptSuggestion {
  id: string;
  name: string;
  oneLine: string;
  score: number;
  why: string;
}

export interface ConceptSuggestResponse {
  suggestions: ConceptSuggestion[];
}

export interface ConceptPair {
  from: { id: string; name: string };
  to: { id: string; name: string };
  why: string;
  score: number;
}

export interface ConceptPairsResponse {
  pairs: ConceptPair[];
}

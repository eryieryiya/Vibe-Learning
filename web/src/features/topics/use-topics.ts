import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/components/ui/sonner";
import { apiErrorMessage } from "@/lib/api/client";
import { listDoubts } from "@/lib/api/doubts";
import { listDue } from "@/lib/api/review";
import { deleteTopic, getTopic, listTopics } from "@/lib/api/topics";
import type { Mastery, TopicRecord, TopicSpec } from "@/types/common";
import type { DoubtsResponse } from "@/types/doubts";
import type { DueResponse } from "@/types/review";
import type { TopicListItem, TopicListResponse } from "@/types/topics";
import { masteryOfRecord } from "./mastery";
import { clampPage } from "./pagination";
import { useResource, type Resource } from "./use-resource";

/** GET /api/topics */
export function useTopics(): Resource<TopicListResponse> {
  return useResource("topics", async (signal) => {
    const response = await listTopics({ signal });
    // 列表变了，摘要与掌握度跟着重新取
    clearBriefs();
    return response;
  });
}

/** GET /api/due：今天到期的话题 */
export function useDue(): Resource<DueResponse> {
  return useResource("due", (signal) => listDue({ signal }));
}

/** GET /api/doubts?status=open：未决疑点 */
export function useOpenDoubts(): Resource<DoubtsResponse> {
  return useResource("doubts:open", (signal) => listDoubts("open", { signal }));
}

export type DeleteResult = { ok: true } | { ok: false; message: string };

export interface TopicListState {
  topics: TopicListItem[];
  total: number;
  /** 当前页，从 0 起，已夹回有效范围 */
  page: number;
  setPage: (page: number) => void;
  loading: boolean;
  error: string | null;
  reload: () => void;
  /** 移入回收站；成功后重新拉列表 */
  remove: (id: string) => Promise<DeleteResult>;
}

/** 话题列表：分页状态 + 删除后刷新 */
export function useTopicList(): TopicListState {
  const { data, error, loading, reload } = useTopics();
  const topics = useMemo(() => (Array.isArray(data?.topics) ? data.topics : []), [data]);
  const [rawPage, setRawPage] = useState(0);

  const remove = useCallback(
    async (id: string): Promise<DeleteResult> => {
      try {
        const response = await deleteTopic(id);
        dropBrief(id);
        toast.success(`《${response.title || "这篇"}》已移入回收站`);
        reload();
        return { ok: true };
      } catch (error) {
        return { ok: false, message: apiErrorMessage(error) };
      }
    },
    [reload],
  );

  return {
    topics,
    total: typeof data?.total === "number" ? data.total : topics.length,
    page: clampPage(rawPage, topics.length),
    setPage: setRawPage,
    loading,
    error,
    reload,
    remove,
  };
}

/* ---------- 列表项的摘要与掌握度 ---------- */

/**
 * /api/topics 不带摘要与掌握度，列表项按页补拉话题记录（每页最多 20 条，并发 4）。
 * 结果按 id 缓存，切页不重复拉；列表重新加载时整份作废。
 */
export interface TopicBrief {
  summary: string;
  mastery: Mastery;
}

const BRIEF_CONCURRENCY = 4;
const briefCache = new Map<string, TopicBrief>();

export function dropBrief(id: string): void {
  briefCache.delete(id);
}

export function clearBriefs(): void {
  briefCache.clear();
}

function readBriefs(ids: readonly string[]): Record<string, TopicBrief> {
  const briefs: Record<string, TopicBrief> = {};
  for (const id of ids) {
    const brief = briefCache.get(id);
    if (brief) briefs[id] = brief;
  }
  return briefs;
}

function briefOf(record: TopicRecord): TopicBrief {
  const spec = record.spec as TopicSpec | undefined;
  return {
    summary: typeof spec?.summary === "string" ? spec.summary : "",
    mastery: masteryOfRecord(record),
  };
}

export function useTopicBriefs(ids: readonly string[]): Record<string, TopicBrief> {
  const key = JSON.stringify(ids);
  const [state, setState] = useState<{ key: string; briefs: Record<string, TopicBrief> }>({
    key: "",
    briefs: {},
  });

  useEffect(() => {
    const all = JSON.parse(key) as string[];
    const missing = all.filter((id) => !briefCache.has(id));
    if (missing.length === 0) return;
    const controller = new AbortController();
    let alive = true;
    void (async () => {
      for (let start = 0; start < missing.length; start += BRIEF_CONCURRENCY) {
        const chunk = missing.slice(start, start + BRIEF_CONCURRENCY);
        const settled = await Promise.allSettled(
          chunk.map((id) => getTopic(id, { signal: controller.signal })),
        );
        if (!alive) return;
        settled.forEach((result, index) => {
          if (result.status === "fulfilled") briefCache.set(chunk[index], briefOf(result.value));
        });
        setState({ key, briefs: readBriefs(all) });
      }
    })();
    return () => {
      alive = false;
      controller.abort();
    };
  }, [key]);

  return state.key === key ? state.briefs : readBriefs(JSON.parse(key) as string[]);
}

import { useCallback, useEffect, useRef, useState } from "react";
import { apiErrorMessage } from "@/lib/api/client";

/**
 * 一次 GET 的生命周期：加载中 → 数据 / 错误。
 * - 同一份数据（key 不变）重新拉取时保留旧数据，只标记 refreshing，避免列表闪成骨架。
 * - 换 key（例如换搜索词）时旧数据立即作废。
 * - 卸载、换 key 或 enabled 变 false 时取消在途请求；被取消的请求不写状态。
 */
export interface Resource<T> {
  data: T | null;
  error: string | null;
  /** 还没有这一份数据 */
  loading: boolean;
  /** 已有数据，后台刷新中 */
  refreshing: boolean;
  reload: () => void;
}

interface Snapshot<T> {
  key: string;
  tick: number;
  data: T | null;
  error: string | null;
}

export function useResource<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  enabled = true,
): Resource<T> {
  const [tick, setTick] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot<T>>({
    key: "",
    tick: -1,
    data: null,
    error: null,
  });
  const loadRef = useRef(load);

  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let alive = true;
    loadRef.current(controller.signal).then(
      (data) => {
        if (alive) setSnapshot({ key, tick, data, error: null });
      },
      (error: unknown) => {
        if (alive) setSnapshot({ key, tick, data: null, error: apiErrorMessage(error) });
      },
    );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [key, tick, enabled]);

  const reload = useCallback(() => setTick((current) => current + 1), []);
  const hasData = snapshot.key === key;

  return {
    data: hasData ? snapshot.data : null,
    error: hasData ? snapshot.error : null,
    loading: enabled && !hasData,
    refreshing: enabled && hasData && snapshot.tick !== tick,
    reload,
  };
}

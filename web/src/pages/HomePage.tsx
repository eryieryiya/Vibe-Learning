import { useCallback, useState } from "react";
import { Compass } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Workbench } from "@/components/shell/Workbench";
import { Button } from "@/components/ui/button";
import { useUIStore } from "@/stores/ui";
import { AskBox } from "@/features/ask/AskBox";
import { DueCard } from "@/features/topics/DueCard";
import { TodayCard } from "@/features/slots/TodayCard";
import { AgentCard } from "@/features/agent/AgentCard";
import { OpenDoubtsCard } from "@/features/topics/OpenDoubtsCard";
import { SearchBox } from "@/features/topics/SearchBox";
import { SearchResults } from "@/features/topics/SearchResults";
import { TopicList } from "@/features/topics/TopicList";
import { useDue, useOpenDoubts, useTopicList } from "@/features/topics/use-topics";

/**
 * 首页，三栏：
 * 左栏「画新的」、查找、话题列表；中间搜索结果与今天练这个；右栏未决疑点。
 * 宽屏（≥1280px）三栏各自滚动，窄屏单列整页滚动。
 */
export default function HomePage() {
  const [searchParams] = useSearchParams();
  const initialQuery = (searchParams.get("q") ?? "").trim();
  const [query, setQuery] = useState(initialQuery);
  const [showHint, setShowHint] = useState(() => {
    try {
      return localStorage.getItem("vibe-first-hint") !== "1";
    } catch {
      return true;
    }
  });
  const dismissHint = useCallback(() => {
    setShowHint(false);
    try {
      localStorage.setItem("vibe-first-hint", "1");
    } catch {
      // 隐私模式等场景下忽略
    }
  }, []);
  const setTourOpen = useUIStore((state) => state.setTourOpen);
  const list = useTopicList();
  const due = useDue();
  const doubts = useOpenDoubts();
  const { remove } = list;
  const reloadDue = due.reload;
  const reloadDoubts = doubts.reload;

  // 删掉的话题可能也在到期列表或疑点里，一并刷新
  const handleDelete = useCallback(
    async (id: string) => {
      const result = await remove(id);
      if (result.ok) {
        reloadDue();
        reloadDoubts();
      }
      return result;
    },
    [remove, reloadDue, reloadDoubts],
  );

  return (
    <Workbench
      className="page-fade"
      left={
        <div className="flex flex-col gap-5 p-4">
          <AskBox />
          <SearchBox onQueryChange={setQuery} initialQuery={initialQuery} />
          <TopicList
            topics={list.topics}
            page={list.page}
            onPageChange={list.setPage}
            loading={list.loading}
            error={list.error}
            onRetry={list.reload}
            onDelete={handleDelete}
          />
        </div>
      }
      right={
        <OpenDoubtsCard
          doubts={doubts.data?.doubts ?? []}
          open={doubts.data?.open ?? 0}
          loading={doubts.loading}
          error={doubts.error}
          onRetry={doubts.reload}
        />
      }
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-6">
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-2xl">首页</h1>
            <p className="mt-1 text-sm text-muted-foreground">一个概念一张卡，卡与卡连成体系。</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setTourOpen(true)}>
            <Compass aria-hidden="true" />
            使用向导
          </Button>
        </header>

        {query ? <SearchResults query={query} /> : null}

        {showHint ? (
          <section className="rounded-xl border border-border bg-card p-5" aria-label="第一次使用">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-base">第一次使用，按这三步走</h2>
              <Button variant="ghost" size="sm" onClick={dismissHint}>
                知道了
              </Button>
            </div>
            <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-sm text-muted-foreground">
              <li>在左侧「画新的」写下一个你真正想弄懂的问题，点「画给我看」，约 20–60 秒生成一张逐页生长的图。</li>
              <li>读完后点底部「验」做随堂检验，再点「重建」闭卷写要点、「讲一遍」讲给外行听；漏掉的点会记进右侧疑点。</li>
              <li>在「今天」卡片里定一个每周固定时段，到点这里会出现该学什么；右上角「使用向导」可逐步看 9 步。</li>
            </ol>
            <p className="mt-2 text-xs text-muted-foreground">左侧已经放好两篇示例话题，可以直接点开看；这段提示点「知道了」后不再出现。</p>
          </section>
        ) : null}

        <AgentCard />

        <TodayCard />

        <DueCard
          due={due.data?.due ?? []}
          loading={due.loading}
          error={due.error}
          onRetry={due.reload}
        />
      </div>
    </Workbench>
  );
}

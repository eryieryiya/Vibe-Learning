import { AskBox } from "@/features/ask/AskBox";
import { FollowupBox } from "@/features/ask/FollowupBox";
import { TopicList } from "@/features/topics/TopicList";
import { useTopicList } from "@/features/topics/use-topics";

/**
 * 左侧提问区：上面「画新的」永远开新话题，中间「追问」只作用于当前话题，
 * 下面是话题列表，方便在生成期间继续浏览/切换别的话题。
 */
export function AskRail(props: { topicId: string | null }) {
  const { topicId } = props;
  const list = useTopicList();

  return (
    <div className="flex flex-col gap-5 p-4">
      <AskBox />
      <div className="border-t border-border pt-4">
        <FollowupBox topicId={topicId} />
      </div>
      <div className="border-t border-border pt-4">
        <TopicList
          topics={list.topics}
          page={list.page}
          onPageChange={list.setPage}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          onDelete={async (id) => {
            const result = await list.remove(id);
            return result;
          }}
        />
      </div>
    </div>
  );
}

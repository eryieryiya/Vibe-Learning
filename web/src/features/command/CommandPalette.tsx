import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ExternalLink, MessageSquarePlus, Moon, Sun } from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { NAV_ITEMS } from "@/components/shell/nav-items";
import { ASK_INPUT_ID } from "@/features/ask/ask-store";
import { topicPath } from "@/features/topics/paths";
import { useResource } from "@/features/topics/use-resource";
import { listTopics } from "@/lib/api/topics";
import { useTheme } from "@/lib/theme";
import { useUIStore } from "@/stores/ui";
import type { TopicListItem } from "@/types/topics";

/** 没输入时只列最近几篇；输入后按匹配数封顶，避免面板被撑成长列表 */
const IDLE_TOPICS = 8;
const SEARCH_TOPICS = 14;

function topicText(topic: TopicListItem): string {
  const tags = Array.isArray(topic.tags) ? topic.tags : [];
  return [topic.id, topic.title, topic.question, tags.join(" ")].filter(Boolean).join(" ");
}

/** 聚焦「画新的」输入框：已经在首页就立刻聚焦，否则等路由切过去再试 */
function focusAskInput(): void {
  const focus = (): boolean => {
    const input = document.getElementById(ASK_INPUT_ID);
    if (!(input instanceof HTMLElement)) return false;
    input.focus();
    return true;
  };
  if (focus()) return;
  window.requestAnimationFrame(() => {
    if (!focus()) window.setTimeout(focus, 120);
  });
}

/**
 * 命令面板：搜索话题、跳转页面、快捷动作。
 * 开关状态来自 useUIStore.commandOpen，Ctrl+K 由 AppShell 注册；这里只负责展示与跳转。
 */
export function CommandPalette() {
  const open = useUIStore((state) => state.commandOpen);
  const setOpen = useUIStore((state) => state.setCommandOpen);
  const navigate = useNavigate();
  const { resolved, toggleTheme } = useTheme();
  const [query, setQuery] = useState("");
  // 每次打开都重新拉话题，保证新建或删除后列表是新的；拉取期间先显示上一次的
  const topics = useResource("cmd-topics", (signal) => listTopics({ signal }), open);

  const close = () => setOpen(false);
  const go = (to: string) => {
    close();
    navigate(to);
  };

  const keyword = query.trim().toLowerCase();
  const all = topics.data?.topics ?? [];
  const matched = keyword
    ? all.filter((topic) => topicText(topic).toLowerCase().includes(keyword))
    : all;
  const shown = matched.slice(0, keyword ? SEARCH_TOPICS : IDLE_TOPICS);

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
      className="top-[12%] max-w-xl translate-y-0"
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="搜索话题，或输入命令…"
      />
      <CommandList>
        <CommandEmpty>没有匹配的结果</CommandEmpty>

        <CommandGroup heading="话题">
          {topics.loading ? (
            <CommandItem value="loading" disabled>
              正在加载话题…
            </CommandItem>
          ) : null}
          {topics.error ? (
            <CommandItem value="reload" forceMount onSelect={() => topics.reload()}>
              <span className="truncate">话题加载失败，点此重试</span>
              <CommandShortcut className="max-w-56 truncate">{topics.error}</CommandShortcut>
            </CommandItem>
          ) : null}
          {shown.map((topic) => (
            <CommandItem
              key={topic.id}
              value={topicText(topic)}
              onSelect={() => go(topicPath(topic.id))}
            >
              <span className="truncate">{topic.title || topic.question || topic.id}</span>
              <CommandShortcut>{topic.steps} 页</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="跳转">
          {NAV_ITEMS.map((item) => (
            <CommandItem
              key={item.to}
              value={`${item.label} ${item.to}`}
              onSelect={() => go(item.to)}
            >
              {item.label}
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="动作">
          <CommandItem
            value="提一个新问题 画新的"
            onSelect={() => {
              close();
              navigate("/");
              focusAskInput();
            }}
          >
            <MessageSquarePlus aria-hidden="true" />
            提一个新问题
            <CommandShortcut>画新的</CommandShortcut>
          </CommandItem>
          <CommandItem
            value="切换深浅色 主题 外观"
            onSelect={() => {
              close();
              toggleTheme();
            }}
          >
            {resolved === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
            切换深浅色
            <CommandShortcut>{resolved === "dark" ? "当前深色" : "当前浅色"}</CommandShortcut>
          </CommandItem>
          <CommandItem
            value="打开旧版页面 legacy"
            onSelect={() => {
              close();
              window.location.assign("/legacy");
            }}
          >
            <ExternalLink aria-hidden="true" />
            打开旧版页面
            <CommandShortcut>/legacy</CommandShortcut>
          </CommandItem>
        </CommandGroup>
      </CommandList>
      <div className="flex items-center gap-3 border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
        <span>↑↓ 选择</span>
        <span>Enter 打开</span>
        <span>Esc 关闭</span>
      </div>
    </CommandDialog>
  );
}

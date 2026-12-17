import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const DEBOUNCE_MS = 300;

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** 全文搜索输入框：输入停 300ms 后把查询词交给上层；`/` 键聚焦，清空立即生效 */
export function SearchBox({
  onQueryChange,
  initialQuery = "",
  className,
}: {
  onQueryChange: (query: string) => void;
  initialQuery?: string;
  className?: string;
}) {
  const [text, setText] = useState(initialQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);
  const notifyRef = useRef(onQueryChange);

  useEffect(() => {
    notifyRef.current = onQueryChange;
  });

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      inputRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const stopTimer = () => {
    if (timerRef.current === null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  const onChange = (value: string) => {
    setText(value);
    stopTimer();
    if (value.trim() === "") {
      notifyRef.current("");
      return;
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      notifyRef.current(value.trim());
    }, DEBOUNCE_MS);
  };

  const clear = () => {
    setText("");
    stopTimer();
    notifyRef.current("");
    inputRef.current?.focus();
  };

  return (
    <section aria-labelledby="search-box-heading" className={cn("flex flex-col gap-2", className)}>
      <h2
        id="search-box-heading"
        className="font-sans text-xs font-semibold tracking-wide text-muted-foreground"
      >
        查找
      </h2>
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          ref={inputRef}
          type="search"
          value={text}
          onChange={(event) => onChange(event.target.value)}
          placeholder="搜索标题、正文、术语…"
          aria-label="全文搜索"
          className="bg-muted/60 pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden"
        />
        {text ? (
          <button
            type="button"
            onClick={clear}
            aria-label="清空搜索"
            className="absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[11px] text-muted-foreground">
            /
          </kbd>
        )}
      </div>
    </section>
  );
}

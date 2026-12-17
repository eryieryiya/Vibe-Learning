import { useEffect, useId, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { editStep, listEdits, rewriteStep, rollbackStep } from "@/lib/api/explain";
import { updateTopicMeta } from "@/lib/api/topics";
import type { EditEntry } from "@/types/common";
import type { RewriteStyle } from "@/types/explain";
import { readableError } from "./readable-error";

const SOURCE_LABEL: Record<string, string> = {
  turn: "追问",
  critic: "质检",
  daily: "每日复检",
  user: "你手改",
  rollback: "回滚",
  rewrite: "换个说法",
  style: "润色",
  doubt: "疑点核查",
  meta: "标题标签",
};

function formatTime(ts: number | undefined): string {
  if (!ts || !Number.isFinite(ts)) return "";
  const date = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function editPage(entry: EditEntry): number | null {
  if (typeof entry.stepIndex === "number" && Number.isFinite(entry.stepIndex)) return entry.stepIndex;
  if (typeof entry.page === "number" && Number.isFinite(entry.page)) return entry.page;
  return null;
}

/** 编辑第 N 页正文 */
export function EditDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
  index: number;
  initial: string;
  onSaved: () => void;
}) {
  const { open, onOpenChange, topicId, index, initial, onSaved } = props;
  const taId = useId();
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  // 每次打开（或换页 / 换初始文本）时把编辑框重置为当前正文；在渲染期调整，避免 effect 里 setState
  const resetKey = `${open}:${topicId}:${index}:${initial}`;
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setText(initial);
    setFailure(null);
    setSaving(false);
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    setFailure(null);
    try {
      const res = await editStep({ id: topicId, index, detail: text });
      if (!res.ok) {
        setFailure("保存没有成功");
        setSaving(false);
        return;
      }
      setSaving(false);
      onSaved();
      onOpenChange(false);
    } catch (error) {
      setFailure(readableError(error));
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-3rem)] max-w-2xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
        <DialogHeader>
          <DialogTitle>编辑第 {index + 1} 页正文</DialogTitle>
          <DialogDescription>
            支持 Markdown 与 <code className="font-mono">$公式$</code>。保存后这一页记为「你手改过」，自动修订不再覆盖它。
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto pr-1">
          <Label htmlFor={taId} className="text-xs text-muted-foreground">
            正文
          </Label>
          <Textarea
            id={taId}
            value={text}
            onChange={(event) => setText(event.target.value)}
            disabled={saving}
            rows={16}
            className="min-h-72 font-mono text-[13px] leading-relaxed"
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                void save();
              }
            }}
          />
          {failure ? (
            <Alert variant="destructive">
              <AlertTitle>没有保存上</AlertTitle>
              <AlertDescription>{failure}</AlertDescription>
            </Alert>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            取消
          </Button>
          <Button onClick={() => void save()} disabled={saving || text === initial}>
            {saving ? "保存中…" : "保存"}
            <kbd className="font-mono text-[11px] opacity-70">Ctrl+Enter</kbd>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type EditsSnapshot =
  | { key: string; status: "ready"; edits: EditEntry[]; message: "" }
  | { key: string; status: "failed"; edits: EditEntry[]; message: string };

/** 修订记录与回滚 */
export function EditsDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
  onRolledBack: () => void;
}) {
  const { open, onOpenChange, topicId, onRolledBack } = props;
  const [tick, setTick] = useState(0);
  const [snap, setSnap] = useState<EditsSnapshot | null>(null);
  const [rolling, setRolling] = useState<number | null>(null);
  const [rollError, setRollError] = useState<string | null>(null);
  const key = `${topicId}:${tick}`;

  useEffect(() => {
    if (!open || !topicId) return;
    let alive = true;
    const controller = new AbortController();
    listEdits(topicId, { signal: controller.signal }).then(
      (res) => {
        if (!alive) return;
        setSnap({ key, status: "ready", edits: Array.isArray(res.edits) ? res.edits : [], message: "" });
      },
      (error: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setSnap({ key, status: "failed", edits: [], message: readableError(error) });
      },
    );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [open, topicId, key]);

  const current = snap && snap.key === key ? snap : null;
  const loading = current === null;
  const failed = current?.status === "failed";
  const entries = current ? [...current.edits].reverse() : [];

  async function rollback(index: number, position: number) {
    if (rolling !== null) return;
    setRolling(position);
    setRollError(null);
    try {
      await rollbackStep({ id: topicId, index });
      setTick((n) => n + 1);
      onRolledBack();
    } catch (error) {
      setRollError(readableError(error));
      setRolling(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-3rem)] max-w-2xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            修订记录{current ? ` · ${current.edits.length} 条` : ""}
          </DialogTitle>
          <DialogDescription>
            每次手改、追问、质检修订都留一份旧稿。可以按页回滚到上一版，回滚本身也会记一条。
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
          {loading ? (
            <div className="flex flex-col gap-2" aria-label="正在加载修订记录">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : failed ? (
            <Alert variant="destructive">
              <AlertTitle>修订记录没读出来</AlertTitle>
              <AlertDescription>
                <span>{current?.message}</span>
                <Button type="button" size="sm" variant="outline" onClick={() => setTick((n) => n + 1)}>
                  重试
                </Button>
              </AlertDescription>
            </Alert>
          ) : entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">还没有改动记录。</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {entries.map((entry, position) => {
                const page = editPage(entry);
                const source = entry.source || entry.kind || "改动";
                const rollbackable =
                  typeof entry.stepIndex === "number" &&
                  Number.isFinite(entry.stepIndex) &&
                  entry.source !== "rollback";
                return (
                  <li key={`${entry.at ?? 0}-${position}`} className="rounded-md border border-border bg-card p-3">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
                      <span className="font-medium text-foreground">
                        {page !== null ? `第 ${page + 1} 页` : "整篇"}
                      </span>
                      <span className="text-muted-foreground">{SOURCE_LABEL[source] ?? source}</span>
                      <span className="font-mono text-muted-foreground">{formatTime(entry.at)}</span>
                      {rollbackable ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="ml-auto h-7 px-2"
                          disabled={rolling !== null}
                          onClick={() => void rollback(entry.stepIndex as number, position)}
                        >
                          {rolling === position ? "回滚中…" : "回滚本页到上一版"}
                        </Button>
                      ) : null}
                    </div>
                    {entry.before ? (
                      <div className="mt-2">
                        <p className="text-[11px] text-muted-foreground">改前</p>
                        <p className="mt-0.5 max-h-28 overflow-y-auto rounded-sm bg-destructive/5 px-2 py-1 text-xs leading-relaxed whitespace-pre-wrap">
                          {entry.before.slice(0, 300)}
                          {entry.before.length > 300 ? "…" : ""}
                        </p>
                      </div>
                    ) : null}
                    {entry.after ? (
                      <div className="mt-2">
                        <p className="text-[11px] text-muted-foreground">改后</p>
                        <p className="mt-0.5 max-h-28 overflow-y-auto rounded-sm bg-accent px-2 py-1 text-xs leading-relaxed whitespace-pre-wrap">
                          {entry.after.slice(0, 300)}
                          {entry.after.length > 300 ? "…" : ""}
                        </p>
                      </div>
                    ) : null}
                    {entry.reason ? (
                      <p className="mt-2 text-xs text-muted-foreground">原因：{entry.reason}</p>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          )}
          {rollError ? (
            <Alert variant="destructive">
              <AlertTitle>回滚没有成功</AlertTitle>
              <AlertDescription>{rollError}</AlertDescription>
            </Alert>
          ) : null}
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>关闭</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const REWRITE_OPTIONS: Array<{ style: RewriteStyle; label: string; desc: string }> = [
  { style: "simpler", label: "说得更简单", desc: "句子拆短，术语留一句解释" },
  { style: "example", label: "先举例子", desc: "先举一个例子，再讲原理" },
  { style: "analogy", label: "打个比方", desc: "用一个日常类比开头" },
];

/** 换个说法：只改当前页正文，旧稿留在修订记录里 */
export function RewriteDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
  page: number;
  onDone: () => void;
}) {
  const { open, onOpenChange, topicId, page, onDone } = props;
  const [busy, setBusy] = useState<RewriteStyle | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const resetKey = `${open}:${topicId}:${page}`;
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setBusy(null);
    setFailure(null);
  }

  async function run(style: RewriteStyle) {
    if (busy) return;
    setBusy(style);
    setFailure(null);
    try {
      const res = await rewriteStep({ id: topicId, page, style });
      if (!res.ok) {
        setFailure(res.message || "模型没改出来，稍后再试");
        setBusy(null);
        return;
      }
      setBusy(null);
      onDone();
      onOpenChange(false);
    } catch (error) {
      setFailure(readableError(error));
      setBusy(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>换个说法</DialogTitle>
          <DialogDescription>
            只改第 {page + 1} 页，图和自测不动，旧稿留在修订记录里。
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {REWRITE_OPTIONS.map((option) => (
            <div
              key={option.style}
              className="flex items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium">{option.label}</p>
                <p className="text-xs text-muted-foreground">{option.desc}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={busy !== null}
                onClick={() => void run(option.style)}
              >
                {busy === option.style ? "重写中…" : "重写"}
              </Button>
            </div>
          ))}
        </div>
        {failure ? (
          <Alert variant="destructive">
            <AlertTitle>没有改出来</AlertTitle>
            <AlertDescription>{failure}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy !== null}>
            取消
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function splitTags(raw: string): string[] {
  return raw
    .split(/[,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/** 话题信息：改标题与标签 */
export function MetaDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
  title: string;
  tags: string[];
  onSaved: () => void;
}) {
  const { open, onOpenChange, topicId, title, tags, onSaved } = props;
  const [titleText, setTitleText] = useState(title);
  const [tagsText, setTagsText] = useState(tags.join(", "));
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const resetKey = `${open}:${topicId}`;
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setTitleText(title);
    setTagsText(tags.join(", "));
    setSaving(false);
    setFailure(null);
  }

  async function save() {
    if (saving) return;
    const nextTitle = titleText.trim();
    if (!nextTitle) {
      setFailure("标题不能为空");
      return;
    }
    setSaving(true);
    setFailure(null);
    try {
      await updateTopicMeta({ id: topicId, title: nextTitle, tags: splitTags(tagsText) });
      setSaving(false);
      onSaved();
      onOpenChange(false);
    } catch (error) {
      setFailure(readableError(error));
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>话题信息</DialogTitle>
          <DialogDescription>
            标签用来分组与检索（最多 6 个）；改标题只影响显示，不动正文与结构。
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="meta-title">标题</Label>
            <Input
              id="meta-title"
              value={titleText}
              onChange={(event) => setTitleText(event.target.value)}
              maxLength={40}
              disabled={saving}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="meta-tags">标签</Label>
            <Input
              id="meta-tags"
              value={tagsText}
              onChange={(event) => setTagsText(event.target.value)}
              placeholder="逗号分隔，最多 6 个"
              disabled={saving}
            />
          </div>
          {failure ? (
            <Alert variant="destructive">
              <AlertTitle>没有保存上</AlertTitle>
              <AlertDescription>{failure}</AlertDescription>
            </Alert>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            取消
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? "保存中…" : "保存"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

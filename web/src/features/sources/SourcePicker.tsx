import { useEffect, useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";
import { apiErrorMessage } from "@/lib/api/client";
import { createSource, listSources, uploadSource, type SourceSummary } from "@/lib/api/sources";
import { cn } from "@/lib/utils";
import { useAskStore } from "@/features/ask/ask-store";

/** 提问框里的资料选择：勾选已有资料（最多 3 份），或粘贴文本 / 填网页链接新建 */
export function SourcePicker() {
  const selected = useAskStore((s) => s.sourceIds);
  const toggle = useAskStore((s) => s.toggleSourceId);
  const [open, setOpen] = useState(false);
  const [sources, setSources] = useState<SourceSummary[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function refresh() {
    try {
      const res = await listSources();
      setSources(res.sources ?? []);
    } catch {
      // 列表拉不到时不阻塞提问
    }
  }

  useEffect(() => {
    let alive = true;
    listSources()
      .then((res) => {
        if (alive) setSources(res.sources ?? []);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  async function add() {
    if (!file && !text.trim() && !url.trim()) {
      setError("选择文件、粘贴一段文字，或填一个网页链接");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = file
        ? await uploadSource(file, title)
        : await createSource({
            title: title.trim() || undefined,
            text: text.trim() || undefined,
            url: url.trim() || undefined,
          });
      setDialogOpen(false);
      setTitle("");
      setText("");
      setUrl("");
      setFile(null);
      await refresh();
      toggle(res.source.id);
      setOpen(true);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="self-start text-xs text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {open ? "收起资料" : "资料：先依据资料生成（可选）"}
        {selected.length > 0 ? ` · 已选 ${selected.length}` : ""}
      </button>
      {open ? (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-card p-2.5">
          {sources.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              还没有资料；粘贴课本段落或给一个网页链接，生成时会按资料讲解并标出处。
            </p>
          ) : (
            <div className="flex flex-wrap gap-1">
              {sources.map((s) => {
                const on = selected.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(s.id)}
                    title={`${s.chars} 字`}
                    className={cn(
                      "max-w-[10rem] truncate rounded-full border px-2 py-0.5 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      on
                        ? "border-primary bg-accent text-brand"
                        : "border-border text-muted-foreground hover:bg-accent/60",
                    )}
                  >
                    {s.title || s.id}
                  </button>
                );
              })}
            </div>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 self-start text-xs"
            onClick={() => {
              setDialogOpen(true);
              setError("");
            }}
          >
            ＋ 添加资料（文件 / 网页 / 文本）
          </Button>
          <p className="text-[11px] text-muted-foreground">最多选 3 份；每页会附「出处」并核对原文。</p>
        </div>
      ) : null}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>添加资料</DialogTitle>
            <DialogDescription>
              上传文件（PDF / PPTX / 图片 / TXT / HTML），粘贴一段课本文字，或填写一个公开网页链接；网页会自动提取正文并去掉导航、侧栏等噪声。
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Input placeholder="标题（可选）" value={title} onChange={(e) => setTitle(e.target.value)} />
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground hover:bg-accent/50">
              <input
                type="file"
                aria-label="上传资料文件"
                accept=".pdf,.pptx,.png,.jpg,.jpeg,.webp,.txt,.md,.markdown,.html,.htm"
                className="sr-only"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <span className="truncate text-foreground">{file ? file.name : "选择文件上传（PDF / PPTX / 图片 / TXT / HTML，≤8MB）"}</span>
            </label>
            <p className="text-[11px] text-muted-foreground">
              PDF 取文本层（扫描件请改用图片）；PPTX 按幻灯片顺序取文字；图片由视觉模型识别文字。
            </p>
            <Textarea
              placeholder="粘贴资料原文（至少 50 字）"
              rows={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <Input
              placeholder="或填写网页链接 https://…（与粘贴二选一）"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            {error ? (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button type="button" size="sm" onClick={add} disabled={busy}>
              {busy ? "添加中…" : "添加并选中"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

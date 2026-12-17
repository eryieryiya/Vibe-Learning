import { useEffect, useState } from "react";
import { Download, FileText, Loader2, Save, Upload } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/sonner";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorMessage } from "@/lib/api/client";
import {
  exportAllNotes,
  getNoteMarkdown,
  noteDownloadUrl,
  saveMyNote,
} from "@/lib/api/notes";
import { getTopic } from "@/lib/api/topics";

const MY_NOTE_LIMIT = 8000;

interface NoteSnapshot {
  key: string;
  status: "ready" | "failed";
  text: string;
  message: string;
}

/**
 * 单篇笔记对话框：
 * - 预览并下载该话题的 Markdown 笔记（GET /api/note/{id}.md）；
 * - 写下我的理解（POST /api/mynote，保存后重新拉笔记预览）；
 * - 全部笔记的「导出全部」与「笔记索引」入口。
 */
export function NoteDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topicId: string;
}) {
  const { open, onOpenChange, topicId } = props;
  const key = `${open}:${topicId}`;
  const [tick, setTick] = useState(0);
  const [noteSnap, setNoteSnap] = useState<NoteSnapshot | null>(null);
  const [myKey, setMyKey] = useState("");
  const [myNote, setMyNote] = useState("");
  const [draft, setDraft] = useState<{ key: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!open || !topicId) return;
    let alive = true;
    const controller = new AbortController();
    const requestKey = key;
    void (async () => {
      getNoteMarkdown(topicId, { signal: controller.signal }).then(
        (text) => {
          if (!alive) return;
          setNoteSnap({ key: requestKey, status: "ready", text, message: "" });
        },
        (error: unknown) => {
          if (!alive || controller.signal.aborted) return;
          setNoteSnap({ key: requestKey, status: "failed", text: "", message: apiErrorMessage(error) });
        },
      );
      try {
        const record = await getTopic(topicId, { signal: controller.signal });
        if (!alive) return;
        setMyNote(typeof record.myNote === "string" ? record.myNote : "");
        setMyKey(requestKey);
      } catch {
        // 我的理解读不到不影响预览与下载，编辑框从空开始
        if (alive) {
          setMyNote("");
          setMyKey(requestKey);
        }
      }
    })();
    return () => {
      alive = false;
      controller.abort();
    };
    // tick 用于保存后手动重新拉取笔记
  }, [open, topicId, key, tick]);

  const note = noteSnap && noteSnap.key === key ? noteSnap : null;
  const noteLoading = open && note === null;
  const initialText = myKey === key ? myNote : "";
  const text = draft && draft.key === key ? draft.text : initialText;
  const dirty = myKey === key && text !== initialText;
  const overLimit = text.length > MY_NOTE_LIMIT;

  async function save() {
    if (saving || !topicId) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await saveMyNote({ id: topicId, text });
      const saved = text.slice(0, MY_NOTE_LIMIT);
      setMyNote(saved);
      setMyKey(key);
      setDraft(null);
      toast.success(`已保存${res.length ? `（${res.length} 字）` : ""}`, {
        description: "会写进这篇的笔记与导出文件",
      });
      setTick((n) => n + 1);
    } catch (error) {
      setSaveError(apiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function exportAll() {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await exportAllNotes();
      toast.success(`已导出 ${res.exported} 篇笔记`, {
        description: res.dir ? `保存在 ${res.dir}` : undefined,
      });
    } catch (error) {
      toast.error("导出失败", { description: apiErrorMessage(error) });
    } finally {
      setExporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-3rem)] max-w-3xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
        <DialogHeader>
          <DialogTitle>笔记</DialogTitle>
          <DialogDescription>
            标准 Markdown，可直接用 Obsidian / VS Code 打开；含大纲、分页正文、术语、关系、自测、我的理解与修订记录。
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto pr-1">
          <section className="flex flex-col gap-2" aria-labelledby="note-preview-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="note-preview-heading" className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground">
                <FileText className="size-3.5" aria-hidden="true" />
                单篇笔记预览
              </h3>
              <Button variant="outline" size="sm" asChild disabled={!topicId}>
                <a href={noteDownloadUrl(topicId)} download>
                  <Download aria-hidden="true" />
                  下载 .md
                </a>
              </Button>
            </div>
            {noteLoading ? (
              <div className="flex flex-col gap-2" aria-label="正在加载笔记">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-32 w-full" />
                <Skeleton className="h-20 w-full" />
              </div>
            ) : note?.status === "failed" ? (
              <Alert variant="destructive">
                <AlertTitle>笔记没读出来</AlertTitle>
                <AlertDescription>
                  <span>{note.message}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => setTick((n) => n + 1)}>
                    重试
                  </Button>
                </AlertDescription>
              </Alert>
            ) : (
              <pre className="max-h-80 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
                {note?.text || "（空白笔记）"}
              </pre>
            )}
          </section>

          <section className="flex flex-col gap-2" aria-labelledby="my-note-heading">
            <div className="flex items-baseline justify-between gap-2">
              <Label htmlFor="my-note-input" id="my-note-heading" className="text-xs font-medium tracking-wide text-muted-foreground">
                写下我的理解
              </Label>
              <span className={overLimit ? "text-[11px] text-destructive" : "text-[11px] text-muted-foreground"}>
                {text.length} / {MY_NOTE_LIMIT}
              </span>
            </div>
            <Textarea
              id="my-note-input"
              value={text}
              onChange={(event) => setDraft({ key, text: event.target.value })}
              disabled={saving || myKey !== key}
              rows={6}
              placeholder="用自己的话复述一遍：它是什么、为什么、和什么有关……"
              className="min-h-32 text-sm leading-relaxed"
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                  event.preventDefault();
                  if (dirty && !saving) void save();
                }
              }}
            />
            {overLimit ? (
              <p className="text-xs text-destructive">超过 {MY_NOTE_LIMIT} 字的部分保存时会被截掉。</p>
            ) : null}
            {saveError ? (
              <Alert variant="destructive">
                <AlertTitle>没有保存上</AlertTitle>
                <AlertDescription>{saveError}</AlertDescription>
              </Alert>
            ) : null}
            <div className="flex items-center gap-2">
              <Button onClick={() => void save()} disabled={saving || !dirty || myKey !== key}>
                {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
                {saving ? "保存中…" : "保存我的理解"}
              </Button>
              <span className="text-xs text-muted-foreground">Ctrl+Enter 也可保存</span>
            </div>
          </section>

          <section className="flex flex-col gap-2 border-t border-border pt-4" aria-labelledby="all-notes-heading">
            <h3 id="all-notes-heading" className="text-xs font-medium tracking-wide text-muted-foreground">
              全部笔记
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void exportAll()} disabled={exporting}>
                {exporting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
                {exporting ? "导出中…" : "导出全部"}
              </Button>
              <Button variant="outline" size="sm" asChild>
                <a href="/api/notes/index" target="_blank" rel="noreferrer">
                  <FileText aria-hidden="true" />
                  笔记索引 INDEX.md
                </a>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              导出全部会把所有话题写成 .md 并重建索引，保存到本地数据目录的 notes 文件夹。
            </p>
          </section>
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>关闭</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

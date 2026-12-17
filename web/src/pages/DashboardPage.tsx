import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Archive,
  Copy,
  FileText,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Tags,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/sonner";
import { apiErrorMessage } from "@/lib/api/client";
import { createBackup, listBackups, restoreBackup } from "@/lib/api/backup";
import { backfillTags } from "@/lib/api/misc";
import { getReport, getStats } from "@/lib/api/stats";
import { getSweepStatus, runSweep } from "@/lib/api/quality";
import { listTrash, purgeTopic, restoreTopic } from "@/lib/api/topics";
import { useResource } from "@/features/topics/use-resource";
import type { ReportResponse, StatsResponse } from "@/types/stats";
import type { SweepReport, SweepResponse } from "@/types/quality";

const QUALITY_LABEL: Record<string, string> = {
  pass: "已核验",
  revise: "已修订/待修订",
  failed: "核查失败",
  pending: "核查中",
  none: "未核查",
};

function formatWhen(ts: number): string {
  if (!ts) return "—";
  const date = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatSize(bytes: number): string {
  if (bytes > 1024 * 1024) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.max(0, Math.round(bytes / 1024))} KB`;
}

function formatDate(ts: number): string {
  if (!ts) return "—";
  return new Date(ts * 1000).toLocaleDateString("zh-CN");
}

function StatCard({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-1 py-4">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="font-serif text-2xl font-semibold text-foreground">{value}</span>
        {hint ? <span className="text-[11px] text-muted-foreground">{hint}</span> : null}
      </CardContent>
    </Card>
  );
}

function StatsBody({ stats }: { stats: StatsResponse }) {
  const navigate = useNavigate();
  const quality = stats.quality ?? {};
  const qualityEntries = Object.entries(quality).filter(([, n]) => n > 0);
  const tags = stats.tags ?? [];
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="话题数" value={stats.topics ?? 0} />
        <StatCard label="总页数" value={stats.pages ?? 0} />
        <StatCard label="今天要复盘" value={stats.due ?? 0} hint={`逾期 ${stats.overdue ?? 0} 条`} />
        <StatCard label="累计答题" value={stats.reviews ?? 0} />
        <StatCard label="有正文" value={stats.withDetail ?? 0} hint={`共 ${stats.topics ?? 0} 篇`} />
        <StatCard
          label="未决疑点"
          value={stats.doubts?.open ?? 0}
          hint={`存疑 ${stats.doubts?.stale ?? 0} · 已解决 ${stats.doubts?.resolved ?? 0}`}
        />
        <StatCard label="连续学习" value={`${stats.streak ?? 0} 天`} />
        <StatCard
          label="今日推荐"
          value={stats.focus ? stats.focus.title : "—"}
          hint={stats.focus?.why}
        />
      </div>

      {stats.focus ? (
        <Card className="border-primary/30">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0">
              <p className="font-mono text-xs text-brand">
                {stats.focus.kind === "weak"
                  ? "薄弱优先"
                  : stats.focus.kind === "overdue"
                    ? "逾期优先"
                    : "今天到期"}
              </p>
              <p className="mt-0.5 truncate font-serif text-base font-semibold">{stats.focus.title}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">{stats.focus.why}</p>
            </div>
            <Button asChild>
              <Link to={`/topic/${encodeURIComponent(stats.focus.id)}`}>开始练这个</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">质检分布</CardTitle>
          </CardHeader>
          <CardContent>
            {qualityEntries.length === 0 ? (
              <p className="text-sm text-muted-foreground">还没有质检记录。</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {qualityEntries.map(([key, n]) => {
                  const total = Object.values(quality).reduce((sum, v) => sum + (v || 0), 0);
                  const pct = total ? Math.round((n / total) * 100) : 0;
                  return (
                    <li key={key} className="flex items-center gap-3 text-sm">
                      <span className="w-24 shrink-0 text-xs text-muted-foreground">
                        {QUALITY_LABEL[key] ?? key}
                      </span>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                      </span>
                      <span className="w-10 shrink-0 text-right font-mono text-xs">{n}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">标签分布</CardTitle>
          </CardHeader>
          <CardContent>
            {tags.length === 0 ? (
              <p className="text-sm text-muted-foreground">还没有标签。新生成的话题会自动打标签。</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {tags.map(([tag, n]) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => navigate(`/?q=${encodeURIComponent(tag)}`)}
                    title={`搜「${tag}」`}
                    className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {tag}
                    <span className="font-mono text-[11px] text-muted-foreground">{n}</span>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/**
 * 看板：统计卡片与分布、周报生成与复制、复检（立即复检 / 批量补标签）、
 * 备份（立即备份 / 列表 / 恢复）、回收站（恢复 / 彻底删除）。
 */
export default function DashboardPage() {
  const stats = useResource("stats", (signal) => getStats({ signal }));
  const backups = useResource("backups", (signal) => listBackups({ signal }));
  const trash = useResource("trash", (signal) => listTrash({ signal }));
  const sweep = useResource("sweep", (signal) => getSweepStatus({ signal }));

  const [reportOpen, setReportOpen] = useState(false);
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [backingUp, setBackingUp] = useState(false);
  const [sweeping, setSweeping] = useState(false);
  const [sweepResult, setSweepResult] = useState<SweepReport | null>(null);
  const [backfilling, setBackfilling] = useState(false);
  const [sweepError, setSweepError] = useState<string | null>(null);

  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<
    | { kind: "restore-backup"; name: string }
    | { kind: "purge"; id: string; title: string }
    | null
  >(null);
  const [confirming, setConfirming] = useState(false);

  function refreshAll() {
    stats.reload();
    backups.reload();
    trash.reload();
    sweep.reload();
  }

  const reloadStats = stats.reload;
  const reloadBackups = backups.reload;
  const reloadTrash = trash.reload;
  const reloadSweep = sweep.reload;

  async function openReport() {
    setReportOpen(true);
    setReport(null);
    setReportError(null);
    setReportLoading(true);
    setCopied(false);
    try {
      const res = await getReport();
      setReport(res);
    } catch (error) {
      setReportError(apiErrorMessage(error));
    } finally {
      setReportLoading(false);
    }
  }

  async function copyReport() {
    if (!report?.markdown) return;
    try {
      await navigator.clipboard.writeText(report.markdown);
      setCopied(true);
      toast.success("周报已复制");
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("复制失败，请手动选中文本复制");
    }
  }

  async function handleBackup() {
    if (backingUp) return;
    setBackingUp(true);
    try {
      const res = await createBackup();
      toast.success(`已备份：${res.name}`, { description: `大小 ${formatSize(res.size)}` });
      reloadBackups();
    } catch (error) {
      toast.error("备份失败", { description: apiErrorMessage(error) });
    } finally {
      setBackingUp(false);
    }
  }

  async function handleSweep() {
    if (sweeping) return;
    setSweeping(true);
    setSweepError(null);
    try {
      const res: SweepResponse = await runSweep({ limit: 3 });
      if ("skipped" in res) {
        toast.info("正文核查已关闭，没有执行复检", { description: "可在设置里开启正文核查" });
      } else {
        setSweepResult(res);
        toast.success(`复检完成：查 ${res.checked} 篇，修订 ${res.fixed} 篇，问题 ${res.issues} 处`);
        reloadSweep();
        reloadStats();
      }
    } catch (error) {
      setSweepError(apiErrorMessage(error));
    } finally {
      setSweeping(false);
    }
  }

  async function handleBackfill() {
    if (backfilling) return;
    setBackfilling(true);
    try {
      const res = await backfillTags();
      if (res.ok) {
        toast.success(res.updated ? `已补 ${res.updated} 篇标签` : "message" in res ? res.message : "都有标签了");
        reloadStats();
      } else {
        toast.error(res.message || "打标签失败");
      }
    } catch (error) {
      toast.error("打标签失败", { description: apiErrorMessage(error) });
    } finally {
      setBackfilling(false);
    }
  }

  async function handleRestoreBackup(name: string) {
    if (confirming) return;
    setConfirming(true);
    setRowBusy(`backup:${name}`);
    try {
      const res = await restoreBackup(name);
      const r = res.restored;
      toast.success("已恢复备份", {
        description: `${r.topics ?? 0} 篇话题、${r.courses ?? 0} 门体系、${r.notes ?? 0} 个笔记`,
      });
      setConfirm(null);
      refreshAll();
    } catch (error) {
      toast.error("恢复失败", { description: apiErrorMessage(error) });
    } finally {
      setConfirming(false);
      setRowBusy(null);
    }
  }

  async function handleRestoreTopic(id: string) {
    setRowBusy(`restore:${id}`);
    try {
      await restoreTopic(id);
      toast.success("已从回收站恢复");
      reloadTrash();
      reloadStats();
    } catch (error) {
      toast.error("恢复失败", { description: apiErrorMessage(error) });
    } finally {
      setRowBusy(null);
    }
  }

  async function handlePurge(id: string) {
    if (confirming) return;
    setConfirming(true);
    setRowBusy(`purge:${id}`);
    try {
      await purgeTopic(id);
      toast.success("已彻底删除");
      setConfirm(null);
      reloadTrash();
      reloadStats();
    } catch (error) {
      toast.error("删除失败", { description: apiErrorMessage(error) });
    } finally {
      setConfirming(false);
      setRowBusy(null);
    }
  }

  const lastSweep =
    sweep.data && sweep.data.history.length
      ? sweep.data.history[sweep.data.history.length - 1]
      : null;
  const shownSweep = sweepResult ?? lastSweep;

  return (
    <main className="page-fade mx-auto w-full max-w-5xl px-6 py-page">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-2xl">看板</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            学习进度、内容质量、备份与回收站都在这一页。
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={refreshAll}>
          <RefreshCw aria-hidden="true" />
          刷新
        </Button>
      </header>

      <section aria-labelledby="stats-heading" data-tour="dashboard-stats" className="mt-6">
        <h2 id="stats-heading" className="sr-only">
          学习统计
        </h2>
        {stats.loading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        ) : stats.error ? (
          <Alert variant="destructive">
            <AlertTitle>统计没读出来</AlertTitle>
            <AlertDescription>
              <span>{stats.error}</span>
              <Button type="button" size="sm" variant="outline" onClick={reloadStats}>
                重试
              </Button>
            </AlertDescription>
          </Alert>
        ) : stats.data ? (
          <StatsBody stats={stats.data} />
        ) : null}
      </section>

      <section aria-labelledby="report-heading" className="mt-8">
        <Card>
          <CardHeader>
            <CardTitle id="report-heading" className="flex items-center gap-2 text-base">
              <FileText className="size-4 text-brand" aria-hidden="true" />
              本周周报
            </CardTitle>
            <CardDescription>汇总最近 7 天的学习情况，生成 Markdown 并落盘。</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={() => void openReport()}>
              <FileText aria-hidden="true" />
              生成本周周报
            </Button>
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="sweep-heading" className="mt-5">
        <Card>
          <CardHeader>
            <CardTitle id="sweep-heading" className="text-base">
              每日复检与标签
            </CardTitle>
            <CardDescription>
              每天 03:00 自动核查最多 10 篇；也可以现在手动复检几篇，或给旧话题补标签。
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {sweep.loading ? (
              <Skeleton className="h-16 w-full" />
            ) : sweep.error ? (
              <Alert variant="destructive">
                <AlertTitle>复检状态没读出来</AlertTitle>
                <AlertDescription>
                  <span>{sweep.error}</span>
                  <Button type="button" size="sm" variant="outline" onClick={reloadSweep}>
                    重试
                  </Button>
                </AlertDescription>
              </Alert>
            ) : sweep.data ? (
              <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-sm">
                <p>
                  上次：
                  {lastSweep
                    ? `${formatWhen(lastSweep.at)} · 查 ${lastSweep.checked} 篇 · 修订 ${lastSweep.fixed} 篇 · 问题 ${lastSweep.issues} 处`
                    : "还没跑过"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  待查：{sweep.data.candidates.length} 篇
                </p>
                {shownSweep && shownSweep.items.length ? (
                  <ul className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
                    {shownSweep.items.slice(0, 6).map((item) => (
                      <li key={item.id}>
                        · {item.title || item.id}：{item.status || "—"}
                        {item.revised ? "（已修订）" : ""}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {sweepError ? <p className="text-sm text-destructive">{sweepError}</p> : null}

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void handleSweep()} disabled={sweeping}>
                {sweeping ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />}
                {sweeping ? "复检中…（每篇 10–30 秒）" : "立即复检"}
              </Button>
              <Button variant="outline" size="sm" onClick={() => void handleBackfill()} disabled={backfilling}>
                {backfilling ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Tags aria-hidden="true" />}
                {backfilling ? "打标签中…" : "给旧话题打标签"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section aria-labelledby="backup-heading">
          <Card className="h-full">
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle id="backup-heading" className="flex items-center gap-2 text-base">
                    <Archive className="size-4 text-brand" aria-hidden="true" />
                    备份
                    {backups.data ? ` · ${backups.data.backups.length} 份` : ""}
                  </CardTitle>
                  <CardDescription>
                    包含话题、体系、笔记与设置；恢复会覆盖同名文件，不删除备份里没有的内容。
                  </CardDescription>
                </div>
                <Button size="sm" onClick={() => void handleBackup()} disabled={backingUp}>
                  {backingUp ? <Loader2 className="animate-spin" aria-hidden="true" /> : <UploadCloud aria-hidden="true" />}
                  {backingUp ? "打包中…" : "立即备份"}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {backups.loading ? (
                <div className="flex flex-col gap-2" aria-busy="true">
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                </div>
              ) : backups.error ? (
                <Alert variant="destructive">
                  <AlertTitle>备份列表没读出来</AlertTitle>
                  <AlertDescription>
                    <span>{backups.error}</span>
                    <Button type="button" size="sm" variant="outline" onClick={reloadBackups}>
                      重试
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : backups.data && backups.data.backups.length === 0 ? (
                <p className="text-sm text-muted-foreground">还没有备份。</p>
              ) : backups.data ? (
                <ul className="flex flex-col gap-2">
                  {backups.data.backups.map((b) => {
                    const f = b.files ?? {};
                    const busy = rowBusy === `backup:${b.name}`;
                    return (
                      <li
                        key={b.name}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-xs text-foreground">
                            {formatWhen(b.at)} · {formatSize(b.size)}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {f.topics ?? 0} 篇话题 · {f.courses ?? 0} 门体系 · {f.notes ?? 0} 个笔记
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={rowBusy !== null}
                          onClick={() => setConfirm({ kind: "restore-backup", name: b.name })}
                        >
                          <RotateCcw aria-hidden="true" />
                          {busy ? "恢复中…" : "恢复"}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </CardContent>
          </Card>
        </section>

        <section aria-labelledby="trash-heading">
          <Card className="h-full">
            <CardHeader>
              <CardTitle id="trash-heading" className="flex items-center gap-2 text-base">
                <Trash2 className="size-4 text-brand" aria-hidden="true" />
                回收站{trash.data ? ` · ${trash.data.items.length} 条` : ""}
              </CardTitle>
              <CardDescription>删除的话题会先来这里，可以恢复或彻底删除。</CardDescription>
            </CardHeader>
            <CardContent>
              {trash.loading ? (
                <div className="flex flex-col gap-2" aria-busy="true">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : trash.error ? (
                <Alert variant="destructive">
                  <AlertTitle>回收站没读出来</AlertTitle>
                  <AlertDescription>
                    <span>{trash.error}</span>
                    <Button type="button" size="sm" variant="outline" onClick={reloadTrash}>
                      重试
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : trash.data && trash.data.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">回收站是空的。</p>
              ) : trash.data ? (
                <ul className="flex flex-col gap-2">
                  {trash.data.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm">{item.title || item.id}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                          删除于 {formatDate(item.deletedAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={rowBusy !== null}
                          onClick={() => void handleRestoreTopic(item.id)}
                        >
                          {rowBusy === `restore:${item.id}` ? "恢复中…" : "恢复"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                          disabled={rowBusy !== null}
                          onClick={() => setConfirm({ kind: "purge", id: item.id, title: item.title || item.id })}
                        >
                          {rowBusy === `purge:${item.id}` ? "删除中…" : "彻底删除"}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>
        </section>
      </div>

      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent className="max-h-[calc(100dvh-3rem)] max-w-3xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
          <DialogHeader>
            <DialogTitle>本周周报</DialogTitle>
            <DialogDescription>
              最近 7 天的学习汇总。生成后会同时保存到本地数据目录。
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-col gap-2 overflow-y-auto pr-1">
            {reportLoading ? (
              <div className="flex flex-col gap-2" aria-label="正在汇总周报">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-40 w-full" />
              </div>
            ) : reportError ? (
              <Alert variant="destructive">
                <AlertTitle>周报生成失败</AlertTitle>
                <AlertDescription>
                  <span>{reportError}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => void openReport()}>
                    重试
                  </Button>
                </AlertDescription>
              </Alert>
            ) : report ? (
              <>
                <pre className="rounded-md border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
                  {report.markdown || "（周报内容为空）"}
                </pre>
                {report.file ? (
                  <p className="text-[11px] text-muted-foreground">已保存：{report.file}</p>
                ) : null}
              </>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => void openReport()} disabled={reportLoading}>
              重新生成
            </Button>
            <Button onClick={() => void copyReport()} disabled={!report?.markdown}>
              <Copy aria-hidden="true" />
              {copied ? "已复制" : "复制"}
            </Button>
            <Button variant="ghost" onClick={() => setReportOpen(false)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirm !== null} onOpenChange={(open) => (open ? undefined : setConfirm(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.kind === "restore-backup" ? "恢复这份备份？" : "彻底删除这条话题？"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === "restore-backup"
                ? "当前内容里与备份同名的文件会被覆盖；备份里没有的内容不会删除。恢复后页面数据会刷新。"
                : `「${confirm?.kind === "purge" ? confirm.title : ""}」将被永久删除，这一步不能撤销。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={confirming}>取消</AlertDialogCancel>
            <AlertDialogAction
              className={
                confirm?.kind === "purge"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined
              }
              disabled={confirming}
              onClick={(event) => {
                event.preventDefault();
                if (!confirm) return;
                if (confirm.kind === "restore-backup") void handleRestoreBackup(confirm.name);
                else void handlePurge(confirm.id);
              }}
            >
              {confirming ? "处理中…" : confirm?.kind === "restore-backup" ? "恢复" : "彻底删除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {stats.refreshing || backups.refreshing || trash.refreshing ? (
        <Badge variant="outline" className="fixed right-4 bottom-4 z-30 gap-1.5 bg-card shadow-popover">
          <Loader2 className="animate-spin" aria-hidden="true" />
          刷新中
        </Badge>
      ) : null}
    </main>
  );
}

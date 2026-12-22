import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Activity,
  FileText,
  Gauge,
  FileWarning,
  ListChecks,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/sonner";
import {
  adminUserAction,
  getAdminAudit,
  getAdminOverview,
  getAdminQuota,
  getAdminReports,
  getAdminSources,
  getAdminUsage,
  listAdminUsers,
  type AdminAuditEntry,
  setAdminQuota,
  type AdminOverview,
  type AdminQuota,
  type AdminReport,
  type AdminSourcesResponse,
  type AdminSourceRow,
  type AdminUsageDay,
  type AdminUser,
  type AdminUserAction,
} from "@/lib/api/admin";
import { apiErrorMessage } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";

type Tab = "overview" | "users" | "quota" | "sources" | "reports" | "usage" | "audit";

const TABS: Array<{ key: Tab; label: string; icon: typeof Users }> = [
  { key: "overview", label: "概览", icon: Activity },
  { key: "users", label: "账号", icon: Users },
  { key: "quota", label: "额度", icon: Gauge },
  { key: "sources", label: "资料", icon: FileText },
  { key: "reports", label: "举报", icon: FileWarning },
  { key: "usage", label: "用量", icon: ListChecks },
  { key: "audit", label: "审计", icon: ShieldCheck },
];

function kindLabel(kind: string): string {
  switch (kind) {
    case "text":
      return "文本";
    case "url":
      return "网页";
    case "pdf":
      return "PDF";
    case "pptx":
      return "PPTX";
    case "image":
      return "图片";
    case "html":
      return "HTML";
    default:
      return kind || "其他";
  }
}

function fmtTime(ts: number | undefined): string {
  if (!ts || !Number.isFinite(ts)) return "";
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function roleBadges(u: AdminUser) {
  const items: Array<{ text: string; cls: string }> = [];
  if (u.admin) items.push({ text: "管理员", cls: "border-primary/50 bg-accent text-brand" });
  if (u.guest) items.push({ text: "游客", cls: "border-border text-muted-foreground" });
  if (!u.guest && !u.admin) items.push({ text: "注册用户", cls: "border-border text-muted-foreground" });
  if (u.disabled) items.push({ text: "已停用", cls: "border-destructive/40 bg-destructive/5 text-destructive" });
  return items;
}

/** 后台管理面板：只在账号模式且当前账号是管理员时可用 */
export default function AdminPage() {
  const mode = useAuthStore((s) => s.mode);
  const user = useAuthStore((s) => s.user);
  const allowed = mode === "account" && Boolean(user?.admin);

  const [tab, setTab] = useState<Tab>("overview");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [self, setSelf] = useState("");
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [usage, setUsage] = useState<AdminUsageDay[]>([]);
  const [audit, setAudit] = useState<AdminAuditEntry[]>([]);
  const [sources, setSources] = useState<AdminSourcesResponse | null>(null);
  const [quota, setQuota] = useState<AdminQuota | null>(null);
  const [quotaForm, setQuotaForm] = useState({ guest: "", user: "", ipGen: "", dailyCap: "" });
  const [quotaDrafts, setQuotaDrafts] = useState<Record<string, string>>({});
  const [quotaBusy, setQuotaBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [appliedQ, setAppliedQ] = useState("");
  const [reload, setReload] = useState(0);
  const [busyId, setBusyId] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");

  const load = useCallback(
    () =>
      Promise.all([
        getAdminOverview(),
        listAdminUsers(appliedQ),
        getAdminReports(),
        getAdminUsage(),
        getAdminAudit(),
        getAdminSources(appliedQ),
        getAdminQuota(),
      ]),
    [appliedQ],
  );

  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    load().then(
      ([ov, us, rp, ug, au, sc, qt]) => {
        if (!alive) return;
        setOverview(ov);
        setUsers(us.users ?? []);
        setSelf(us.self ?? "");
        setReports(rp.reports ?? []);
        setUsage(ug.days ?? []);
        setAudit(au.entries ?? []);
        setSources(sc);
        setQuota(qt);
        setQuotaForm({
          guest: String(qt.defaults.guest),
          user: String(qt.defaults.user),
          ipGen: String(qt.defaults.ipGen),
          dailyCap: String(qt.defaults.dailyCap),
        });
        const drafts: Record<string, string> = {};
        for (const u of qt.users ?? []) {
          drafts[u.id] = u.quotaOverride > 0 ? String(u.quotaOverride) : "";
        }
        setQuotaDrafts(drafts);
        setLoaded(true);
        setError("");
      },
      (err: unknown) => {
        if (!alive) return;
        setError(apiErrorMessage(err));
        setLoaded(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [allowed, load, reload]);

  const mutate = useCallback(
    (id: string, action: AdminUserAction) => {
      setBusyId(id);
      adminUserAction(id, action).then(
        () => {
          setBusyId("");
          setConfirmDelete("");
          toast.success(
            action === "delete"
              ? "已删除账号与它的数据"
              : action === "promote"
                ? "已设为管理员"
                : action === "demote"
                  ? "已取消管理员"
                  : action === "disable"
                    ? "已停用（原有会话同时失效）"
                    : "已启用",
          );
          setReload((n) => n + 1);
        },
        (err: unknown) => {
          setBusyId("");
          toast.error(apiErrorMessage(err));
        },
      );
    },
    [],
  );

  const saveQuotaDefaults = () => {
    const parse = (v: string) => {
      const s = v.trim();
      if (s === "" || !/^\d+$/.test(s)) return Number.NaN;
      return Number(s);
    };
    const guest = parse(quotaForm.guest);
    const user = parse(quotaForm.user);
    const ipGen = parse(quotaForm.ipGen);
    const dailyCap = parse(quotaForm.dailyCap);
    if ([guest, user, ipGen, dailyCap].some((n) => Number.isNaN(n))) {
      toast.error("额度必须是非负整数");
      return;
    }
    if (guest < 1 || guest > 10000 || user < 1 || user > 10000) {
      toast.error("游客 / 注册用户每日额度需在 1–10000 之间");
      return;
    }
    if (ipGen < 0 || ipGen > 10000 || dailyCap < 0 || dailyCap > 1000000) {
      toast.error("IP 或全站额度超出允许范围");
      return;
    }
    setQuotaBusy(true);
    setAdminQuota({ guest, user, ipGen, dailyCap }).then(
      () => {
        setQuotaBusy(false);
        toast.success("全局额度已更新");
        setReload((n) => n + 1);
      },
      (err: unknown) => {
        setQuotaBusy(false);
        toast.error(apiErrorMessage(err));
      },
    );
  };

  const saveUserQuota = (uid: string, draft: string) => {
    const s = draft.trim();
    if (s !== "" && !/^\d+$/.test(s)) {
      toast.error("个人额度必须是非负整数（0 表示恢复默认）");
      return;
    }
    const limit = s === "" ? 0 : Number(s);
    if (limit < 0 || limit > 10000) {
      toast.error("个人额度需在 0–10000 之间");
      return;
    }
    setBusyId(uid);
    adminUserAction(uid, "quota", { limit }).then(
      () => {
        setBusyId("");
        toast.success(limit === 0 ? "已恢复默认额度" : `个人额度已设为 ${limit} 次/日`);
        setReload((n) => n + 1);
      },
      (err: unknown) => {
        setBusyId("");
        toast.error(apiErrorMessage(err));
      },
    );
  };

  const search = (event: FormEvent) => {
    event.preventDefault();
    setAppliedQ(q.trim());
    setLoaded(false);
  };

  if (!allowed) {
    return (
      <main className="page-fade mx-auto w-full max-w-3xl px-6 py-10">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">后台管理</CardTitle>
            <CardDescription>
              {mode !== "account"
                ? "本地模式没有后台管理；用账号模式（VIBE_LEARNING_AUTH=1）启动后再来。"
                : "这个账号不是管理员。"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" size="sm" asChild>
              <Link to="/">回首页</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="page-fade mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl">后台管理</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            当前管理员：{user?.email}
            {overview ? ` · 版本 ${overview.version} · 已运行 ${Math.floor(overview.uptimeSec / 60)} 分钟` : ""}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setLoaded(false);
            setReload((n) => n + 1);
          }}
        >
          <RefreshCw aria-hidden="true" />
          刷新
        </Button>
      </header>

      <nav aria-label="管理分区" className="mt-4 flex flex-wrap gap-1.5">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            aria-current={tab === key ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
              tab === key
                ? "border-primary/50 bg-accent text-brand"
                : "border-border text-muted-foreground hover:bg-accent/60",
            )}
          >
            <Icon aria-hidden="true" className="size-4" />
            {label}
          </button>
        ))}
      </nav>

      {error ? (
        <p role="alert" className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {!loaded ? (
        <div className="mt-5 flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : (
        <div className="mt-5">
          {tab === "overview" && overview ? (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <StatCard label="账号总数" value={overview.users.total}
                  hint={`注册 ${overview.users.registered} · 游客 ${overview.users.guests}`} />
                <StatCard label="管理员" value={overview.users.admins} hint={`停用 ${overview.users.disabled}`} />
                <StatCard label="话题总数" value={overview.topics} hint="全站所有账号" />
                <StatCard label="今日生成" value={overview.today.generations} hint={`${overview.today.activeUsers} 人用过`} />
                <StatCard label="举报记录" value={overview.reports} hint="reports.jsonl 条数" />
                <StatCard label="资料总数" value={sources?.total ?? 0} hint={`${sources?.summary.users ?? 0} 个来源账号`} />
              </div>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">最近 7 天生成</CardTitle>
                </CardHeader>
                <CardContent>
                  <UsageTable days={overview.usage7 ?? []} />
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">事件库（SQLite）</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  {overview.db?.enabled ? (
                    <div className="flex flex-col gap-1">
                      <p className="font-mono text-xs">
                        {overview.db.file} · schema v{overview.db.schemaVersion} · SQLite {overview.db.sqliteVersion} ·{" "}
                        {Math.round((overview.db.sizeBytes ?? 0) / 1024)} KB
                      </p>
                      <p>
                        共 {overview.db.total ?? 0} 条事件，今日 {overview.db.today ?? 0} 条
                        {overview.db.byKind?.length
                          ? `：${overview.db.byKind.map((x) => `${x.kind} ${x.count}`).join(" / ")}`
                          : ""}
                      </p>
                      {overview.db.counts ? (
                        <p className="font-mono text-xs">
                          {Object.entries(overview.db.counts)
                            .map(([k, v]) => `${k} ${v}`)
                            .join(" · ")}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    "事件库未启用"
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}

          {tab === "users" ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">账号</CardTitle>
                <CardDescription>
                  停用会让该账号当前会话立即失效；不能停用、降级或删除自己；最后一名管理员受保护。
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <form onSubmit={search} className="flex flex-wrap gap-2">
                  <Input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="按邮箱或编号搜索"
                    aria-label="搜索账号"
                    className="h-8 w-56 text-sm"
                  />
                  <Button type="submit" variant="outline" size="sm">
                    <Search aria-hidden="true" />
                    搜索
                  </Button>
                </form>
                {users.length === 0 ? (
                  <p className="text-sm text-muted-foreground">没有符合条件的账号。</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {users.map((u) => {
                      const isSelf = u.id === self;
                      const busy = busyId === u.id;
                      return (
                        <li key={u.id} className="rounded-md border border-border bg-card p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">
                                {u.email || "（未绑定邮箱的游客）"}
                                {isSelf ? <span className="ml-1 text-xs text-muted-foreground">（你）</span> : null}
                              </p>
                              <p className="font-mono text-[11px] text-muted-foreground">
                                {u.id} · 建号 {fmtTime(u.createdAt)} · 话题 {u.topics} · 今日 {u.usageToday}/{u.quotaLimit ?? "—"}
                                {u.quotaOverride ? "（个人额度）" : ""}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {roleBadges(u).map((b) => (
                                <span key={b.text} className={cn("rounded-full border px-2 py-0.5 text-[11px]", b.cls)}>
                                  {b.text}
                                </span>
                              ))}
                            </div>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy || isSelf}
                              onClick={() => mutate(u.id, u.disabled ? "enable" : "disable")}
                            >
                              {u.disabled ? "启用" : "停用"}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy || isSelf}
                              onClick={() => mutate(u.id, u.admin ? "demote" : "promote")}
                            >
                              {u.admin ? "取消管理员" : "设为管理员"}
                            </Button>
                            {confirmDelete === u.id ? (
                              <Button variant="outline" size="sm" disabled={busy || isSelf} onClick={() => mutate(u.id, "delete")}>
                                <Trash2 aria-hidden="true" />
                                确认删除（连数据一起）
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy || isSelf}
                                onClick={() => setConfirmDelete(u.id)}
                              >
                                <Trash2 aria-hidden="true" />
                                删除
                              </Button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : null}

          {tab === "quota" && quota ? (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard label="游客每日" value={quota.defaults.guest} hint="每个游客账号的每日生成次数" />
                <StatCard label="注册用户每日" value={quota.defaults.user} hint="每个注册账号的每日生成次数" />
                <StatCard label="今日生成" value={quota.today.total} hint={`${quota.today.active} 人用过`} />
                <StatCard
                  label="全站每日上限"
                  value={quota.defaults.dailyCap}
                  hint={quota.defaults.dailyCap > 0 ? "达到后拒绝新请求" : "0 表示不限"}
                />
              </div>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">全局额度（仅管理员可改）</CardTitle>
                  <CardDescription>
                    修改后立刻对之后的请求生效；请求一旦准入就会处理完，不会被额度变化或并发请求中断；失败会退还额度。变更记入审计。
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                      游客每日
                      <Input
                        className="h-8 text-sm"
                        inputMode="numeric"
                        aria-label="游客每日额度"
                        value={quotaForm.guest}
                        onChange={(e) => setQuotaForm((f) => ({ ...f, guest: e.target.value }))}
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                      注册用户每日
                      <Input
                        className="h-8 text-sm"
                        inputMode="numeric"
                        aria-label="注册用户每日额度"
                        value={quotaForm.user}
                        onChange={(e) => setQuotaForm((f) => ({ ...f, user: e.target.value }))}
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                      每 IP 每日生成（0 不限）
                      <Input
                        className="h-8 text-sm"
                        inputMode="numeric"
                        aria-label="每 IP 每日生成数"
                        value={quotaForm.ipGen}
                        onChange={(e) => setQuotaForm((f) => ({ ...f, ipGen: e.target.value }))}
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                      全站每日上限（0 不限）
                      <Input
                        className="h-8 text-sm"
                        inputMode="numeric"
                        aria-label="全站每日上限"
                        value={quotaForm.dailyCap}
                        onChange={(e) => setQuotaForm((f) => ({ ...f, dailyCap: e.target.value }))}
                      />
                    </label>
                  </div>
                  <Button type="button" size="sm" className="self-start" disabled={quotaBusy} onClick={saveQuotaDefaults}>
                    {quotaBusy ? "保存中…" : "保存全局额度"}
                  </Button>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">今日用量与个人额度</CardTitle>
                  <CardDescription>个人额度填 0 保存即恢复为默认；留空也按默认处理。</CardDescription>
                </CardHeader>
                <CardContent>
                  {quota.users.length === 0 ? (
                    <p className="text-sm text-muted-foreground">还没有账号。</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {quota.users.map((u) => (
                        <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card p-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">
                              {u.email || "（未绑定邮箱的游客）"}
                              {u.guest ? <span className="ml-1 text-[11px] text-muted-foreground">游客</span> : null}
                              {u.disabled ? <span className="ml-1 text-[11px] text-destructive">已停用</span> : null}
                            </p>
                            <p className="font-mono text-[11px] text-muted-foreground">
                              今日 {u.used} / {u.limit}
                              {u.quotaOverride > 0 ? ` · 个人额度 ${u.quotaOverride}` : " · 默认额度"}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Input
                              className="h-7 w-20 text-xs"
                              inputMode="numeric"
                              aria-label={`${u.email || u.id} 个人额度`}
                              placeholder="默认"
                              value={quotaDrafts[u.id] ?? ""}
                              onChange={(e) => setQuotaDrafts((d) => ({ ...d, [u.id]: e.target.value }))}
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs"
                              disabled={busyId === u.id}
                              onClick={() => saveUserQuota(u.id, quotaDrafts[u.id] ?? "")}
                            >
                              保存
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}

          {tab === "sources" ? (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard label="资料总数" value={sources?.total ?? 0} hint={`当前展示 ${sources?.shown ?? 0} 条`} />
                <StatCard label="总字数" value={sources?.summary.chars ?? 0} hint="提取后的字符数" />
                <StatCard label="来源账号" value={sources?.summary.users ?? 0} hint={`${sources?.summary.kinds ?? 0} 种来源类型`} />
                <StatCard
                  label="平均字数"
                  value={sources && sources.total > 0 ? Math.round(sources.summary.chars / sources.total) : 0}
                  hint="每份资料的平均字符数"
                />
              </div>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">按来源类型</CardTitle>
                  <CardDescription>文本 / 网页 / PDF / PPTX / 图片 的导入量；网页为正文提取后保存，图片走视觉模型 OCR。</CardDescription>
                </CardHeader>
                <CardContent>
                  {sources && Object.keys(sources.summary.byKind).length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(sources.summary.byKind).map(([k, n]) => (
                        <span key={k} className="rounded-full border border-border px-2 py-0.5 text-xs">
                          {kindLabel(k)} · {n}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">还没有资料。</p>
                  )}
                  {sources && sources.topUsers.length > 0 ? (
                    <div className="mt-3 flex flex-col gap-1">
                      <p className="text-xs text-muted-foreground">用量前五（按字数）</p>
                      {sources.topUsers.map((u) => (
                        <p key={u.uid || "local"} className="text-xs">
                          <span className="font-medium">{u.owner}</span>
                          <span className="text-muted-foreground"> · {u.count} 份 · {u.chars} 字</span>
                        </p>
                      ))}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">资料列表</CardTitle>
                  <CardDescription>跨账号汇总（含本机资料），最新在前；搜索框同时过滤账号与资料。</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <form onSubmit={search} className="flex flex-wrap gap-2">
                    <Input
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="按标题 / 来源 / 账号搜索"
                      aria-label="搜索资料"
                      className="h-8 w-64 text-sm"
                    />
                    <Button type="submit" variant="outline" size="sm">
                      <Search aria-hidden="true" />
                      搜索
                    </Button>
                  </form>
                  {!sources || sources.sources.length === 0 ? (
                    <p className="text-sm text-muted-foreground">没有符合条件的资料。</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {sources.sources.map((s: AdminSourceRow) => (
                        <li key={`${s.uid}-${s.id}`} className="rounded-md border border-border bg-card p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="min-w-0 truncate text-sm font-medium">{s.title || s.id}</p>
                            <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                              {kindLabel(s.kind)} · {s.chars} 字
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                            {s.owner} · {fmtTime(s.createdAt)}
                            {s.extractor ? ` · 提取 ${s.extractor}` : ""}
                            {s.origin ? ` · ${s.origin}` : ""}
                          </p>
                          {s.preview ? <p className="mt-1 text-xs text-muted-foreground">{s.preview}…</p> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}

          {tab === "reports" ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">内容举报 / 报错</CardTitle>
                <CardDescription>来自每篇讲解区的「报告问题」，最新在前，最多显示 100 条。</CardDescription>
              </CardHeader>
              <CardContent>
                {reports.length === 0 ? (
                  <p className="text-sm text-muted-foreground">还没有举报记录。</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {reports.map((rp, i) => (
                      <li key={i} className="rounded-md border border-border bg-card p-2.5 text-sm">
                        <p>{rp.reason}</p>
                        <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                          {fmtTime(rp.at)} · 账号 {rp.uid || "—"} · 话题 {rp.topicId || "—"} · 页{" "}
                          {typeof rp.page === "number" ? rp.page + 1 : "—"}
                          {rp.detail ? ` · ${rp.detail}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : null}

          {tab === "usage" ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">用量（最近 14 天）</CardTitle>
                <CardDescription>生成次数按日汇总，供成本与额度评估。</CardDescription>
              </CardHeader>
              <CardContent>
                <UsageTable days={usage} />
              </CardContent>
            </Card>
          ) : null}

          {tab === "audit" ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">管理操作审计</CardTitle>
                <CardDescription>每一次停用 / 启用 / 授权 / 删除都会留一条，只追加不修改。</CardDescription>
              </CardHeader>
              <CardContent>
                {audit.length === 0 ? (
                  <p className="text-sm text-muted-foreground">还没有管理操作。</p>
                ) : (
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {audit.map((en, i) => (
                      <li key={i} className="flex flex-wrap items-baseline gap-2 rounded-md border border-border bg-card px-2.5 py-1.5">
                        <span className="font-mono text-[11px] text-muted-foreground">{fmtTime(en.at)}</span>
                        <span className="font-medium">{en.admin}</span>
                        <span>→</span>
                        <span className="font-mono text-xs">{en.action}</span>
                        <span className="font-mono text-xs text-muted-foreground">{en.target}</span>
                        {en.detail ? <span className="text-xs text-muted-foreground">{en.detail}</span> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </main>
  );
}

function StatCard({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="rounded-md border border-border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-serif text-2xl">{value}</p>
      {hint ? <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function UsageTable({ days }: { days: AdminUsageDay[] }) {
  const max = Math.max(1, ...days.map((d) => d.total));
  return (
    <ul className="flex flex-col gap-1.5">
      {days.map((d) => (
        <li key={d.day} className="flex items-center gap-2 text-sm">
          <span className="w-24 shrink-0 font-mono text-[11px] text-muted-foreground">{d.day}</span>
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
            <span
              className="block h-full rounded-full bg-primary"
              style={{ width: `${Math.round((d.total / max) * 100)}%` }}
            />
          </span>
          <span className="w-24 shrink-0 text-right text-xs">
            {d.total} 次 · {d.active} 人
          </span>
        </li>
      ))}
    </ul>
  );
}

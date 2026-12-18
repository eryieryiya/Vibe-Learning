import { useEffect, useState } from "react";
import { Compass, Download, Loader2, Moon, RotateCcw, Save, Sun, Monitor } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/sonner";
import { apiErrorMessage } from "@/lib/api/client";
import { exportDownloadUrl } from "@/lib/api/misc";
import { getSettings, saveSettings } from "@/lib/api/settings";
import { useTheme, type ThemeMode } from "@/lib/theme";
import { useUIStore } from "@/stores/ui";
import { SlotSettings } from "@/features/slots/SlotSettings";
import { AccountCard, ImportCard } from "@/features/settings/AccountImport";
import type { Settings, SettingsPatch, SettingsResponse } from "@/types/settings";

type FormValue = string | boolean;
type FormValues = Record<string, FormValue>;

interface FieldDef {
  path: string;
  label: string;
  kind: "bool" | "number" | "text" | "csv" | "select";
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

interface GroupDef {
  title: string;
  description?: string;
  fields: FieldDef[];
}

const GROUPS: GroupDef[] = [
  {
    title: "生成",
    description: "画新话题时用的模型、超时与默认页数。",
    fields: [
      { path: "generate.model", label: "模型", kind: "text", placeholder: "留空用默认模型" },
      { path: "generate.timeout", label: "超时（秒）", kind: "number" },
      { path: "generate.pages", label: "页数（auto 或 2-6）", kind: "text", placeholder: "auto" },
    ],
  },
  {
    title: "评分与自测",
    description: "自测提交后的自动评分，以及自测前是否先自由回忆。",
    fields: [
      { path: "grading.enabled", label: "启用自动评分", kind: "bool" },
      { path: "grading.timeout", label: "评分超时（秒）", kind: "number" },
      { path: "grading.model", label: "评分模型", kind: "text", placeholder: "留空用默认模型" },
      { path: "recall.on", label: "自测前先写一遍（自由回忆）", kind: "bool" },
    ],
  },
  {
    title: "核查",
    description: "正文生成后的质量核查；关闭后不再自动核查。",
    fields: [
      {
        path: "quality.mode",
        label: "模式",
        kind: "select",
        options: [
          { value: "review", label: "review（核查）" },
          { value: "off", label: "off（关闭）" },
        ],
      },
      { path: "quality.autoRevise", label: "发现问题时自动修订", kind: "bool" },
      { path: "quality.model", label: "核查模型", kind: "text", placeholder: "留空用默认模型" },
    ],
  },
  {
    title: "复盘节奏",
    description: "首次间隔、间隔增长、难度系数与算法。改完立即生效。",
    fields: [
      {
        path: "review.algorithm",
        label: "算法",
        kind: "select",
        options: [
          { value: "fsrs", label: "fsrs" },
          { value: "sm2", label: "sm2" },
        ],
      },
      { path: "review.retention", label: "目标记住率（0.8–0.97）", kind: "number" },
      { path: "review.maxInterval", label: "间隔上限（天）", kind: "number" },
      { path: "review.firstInterval.wrong", label: "没想起来（天）", kind: "number" },
      { path: "review.firstInterval.partial", label: "有卡顿（天）", kind: "number" },
      { path: "review.firstInterval.good", label: "顺畅（天）", kind: "number" },
      { path: "review.growth.partial", label: "2 分每次乘", kind: "number" },
      { path: "review.growth.good", label: "3 分每次乘", kind: "text" },
      { path: "review.ease.start", label: "难度系数初始", kind: "number" },
      { path: "review.ease.min", label: "系数下限", kind: "number" },
      { path: "review.ease.stepPartial", label: "卡顿扣系数", kind: "number" },
      { path: "review.ease.stepPenalty", label: "遗忘扣系数", kind: "number" },
    ],
  },
  {
    title: "学习计划",
    description: "复习节奏与到期提醒。",
    fields: [
      {
        path: "plan.mode",
        label: "节奏",
        kind: "select",
        options: [
          { value: "auto", label: "自动（按你的表现算）" },
          { value: "relaxed", label: "轻松：3 / 7 / 16 / 35 / 60 天" },
          { value: "steady", label: "稳步：1 / 3 / 7 / 15 / 30 / 60 天" },
          { value: "dense", label: "密集：1 / 2 / 4 / 8 / 16 / 32 天" },
          { value: "custom", label: "自定义间隔" },
        ],
      },
      { path: "plan.custom", label: "自定义间隔（天，逗号分隔）", kind: "csv", placeholder: "1,3,7,15" },
      { path: "plan.remindOn", label: "到期提醒", kind: "bool" },
      { path: "plan.remindAt", label: "每天提醒时间（HH:MM）", kind: "text", placeholder: "08:30" },
    ],
  },
];

const WEEKDAYS: Array<{ d: number; label: string }> = [
  { d: 1, label: "一" },
  { d: 2, label: "二" },
  { d: 3, label: "三" },
  { d: 4, label: "四" },
  { d: 5, label: "五" },
  { d: 6, label: "六" },
  { d: 7, label: "日" },
];

const THEME_OPTIONS: Array<{ mode: ThemeMode; label: string; icon: typeof Sun }> = [
  { mode: "light", label: "浅色", icon: Sun },
  { mode: "dark", label: "深色", icon: Moon },
  { mode: "system", label: "跟随系统", icon: Monitor },
];

function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((cur, key) => {
    if (cur === null || typeof cur !== "object") return undefined;
    return (cur as Record<string, unknown>)[key];
  }, obj);
}

function setPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".");
  let cur = obj;
  for (const key of parts.slice(0, -1)) {
    const next = cur[key];
    if (next === null || typeof next !== "object") {
      cur[key] = {};
    }
    cur = cur[key] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]] = value;
}

function formFromSettings(settings: Settings): FormValues {
  const form: FormValues = {};
  for (const group of GROUPS) {
    for (const field of group.fields) {
      const value = getPath(settings, field.path);
      if (field.kind === "bool") form[field.path] = Boolean(value);
      else if (field.kind === "csv" && Array.isArray(value)) form[field.path] = value.join(",");
      else form[field.path] = value === undefined || value === null ? "" : String(value);
    }
  }
  const plan = getPath(settings, "plan") as { remindDays?: unknown } | undefined;
  const days = plan?.remindDays;
  form["plan.remindDays"] = Array.isArray(days)
    ? days.join(",")
    : typeof days === "string" && days
      ? days
      : "1,2,3,4,5,6,7";
  return form;
}

function patchFromForm(form: FormValues): SettingsPatch {
  const patch: Record<string, unknown> = {};
  for (const group of GROUPS) {
    for (const field of group.fields) {
      const raw = form[field.path];
      if (field.kind === "bool") {
        setPath(patch, field.path, Boolean(raw));
      } else if (field.kind === "number") {
        const text = String(raw ?? "").trim();
        setPath(patch, field.path, text === "" ? null : Number(text));
      } else if (field.kind === "csv") {
        const list = String(raw ?? "")
          .split(/[,，\s]+/)
          .map((part) => Number(part))
          .filter((n) => Number.isFinite(n) && n > 0);
        setPath(patch, field.path, list);
      } else {
        setPath(patch, field.path, String(raw ?? ""));
      }
    }
  }
  const days = String(form["plan.remindDays"] ?? "");
  setPath(patch, "plan.remindDays", days || "1,2,3,4,5,6,7");
  return patch as SettingsPatch;
}

function toggleRemindDay(current: string, day: number): string {
  const set = new Set(
    current
      .split(/[,，\s]+/)
      .map((part) => Number(part))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= 7),
  );
  if (set.has(day)) set.delete(day);
  else set.add(day);
  const out = [...set].sort((a, b) => a - b);
  return out.length ? out.join(",") : "";
}

type SettingsSnap =
  | {
      key: string;
      status: "ready";
      settings: Settings;
      defaults: Settings;
      form: FormValues;
      notes: string[];
    }
  | { key: string; status: "failed"; message: string };

/**
 * 设置页：生成、评分与自测、核查、复盘节奏、学习计划；
 * 保存后立即生效，越界值由后端夹回并在界面提示；另有导出链接、主题切换与使用向导入口。
 */
export default function SettingsPage() {
  const { mode: themeMode, setTheme } = useTheme();
  const setTourOpen = useUIStore((state) => state.setTourOpen);
  const [tick, setTick] = useState(0);
  const [snap, setSnap] = useState<SettingsSnap | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const key = `settings:${tick}`;

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const requestKey = key;
    getSettings({ signal: controller.signal }).then(
      (res: SettingsResponse) => {
        if (!alive) return;
        setSnap({
          key: requestKey,
          status: "ready",
          settings: res.settings,
          defaults: res.defaults,
          form: formFromSettings(res.settings),
          notes: [],
        });
      },
      (error: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setSnap({ key: requestKey, status: "failed", message: apiErrorMessage(error) });
      },
    );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [key]);

  const current = snap && snap.key === key ? snap : null;
  const loading = current === null;
  const form = current?.status === "ready" ? current.form : {};

  function updateField(path: string, value: FormValue) {
    setSnap((prev) => {
      if (!prev || prev.key !== key || prev.status !== "ready") return prev;
      return { ...prev, form: { ...prev.form, [path]: value }, notes: [] };
    });
    setActionError(null);
  }

  async function handleSave() {
    if (saving || !current || current.status !== "ready") return;
    setSaving(true);
    setActionError(null);
    try {
      const res = await saveSettings(patchFromForm(current.form));
      if (res.ok === true) {
        setSnap({
          key,
          status: "ready",
          settings: res.settings,
          defaults: current.defaults,
          form: formFromSettings(res.settings),
          notes: res.notes ?? [],
        });
        toast.success(res.notes?.length ? "已保存，部分数值已夹回或忽略" : "已保存，立即生效");
      } else {
        setActionError(res.message || "保存失败");
        toast.error(res.message || "保存失败");
      }
    } catch (error) {
      const message = apiErrorMessage(error);
      setActionError(message);
      toast.error("保存失败", { description: message });
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    if (resetting || !current || current.status !== "ready" || saving) return;
    setResetting(true);
    setActionError(null);
    try {
      const res = await saveSettings(current.defaults as unknown as SettingsPatch);
      if (res.ok === true) {
        setSnap({
          key,
          status: "ready",
          settings: res.settings,
          defaults: current.defaults,
          form: formFromSettings(res.settings),
          notes: res.notes ?? [],
        });
        toast.success("已恢复默认");
      } else {
        setActionError(res.message || "恢复默认失败");
        toast.error(res.message || "恢复默认失败");
      }
    } catch (error) {
      const message = apiErrorMessage(error);
      setActionError(message);
      toast.error("恢复默认失败", { description: message });
    } finally {
      setResetting(false);
    }
  }

  const remindDays = String(form["plan.remindDays"] ?? "");

  return (
    <main className="page-fade mx-auto w-full max-w-4xl px-6 py-page">
      <header>
        <h1 className="text-2xl">设置</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          这些只是默认策略，可以随时改，改完立刻生效，不用重启。
        </p>
      </header>

      {loading ? (
        <div className="mt-6 flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      ) : current.status === "failed" ? (
        <Alert variant="destructive" className="mt-6">
          <AlertTitle>设置没读出来</AlertTitle>
          <AlertDescription>
            <span>{current.message}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => setTick((n) => n + 1)}>
              重试
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {current.notes.length ? (
            <Alert className="mt-6">
              <AlertTitle>已保存，以下改动生效</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-4">
                  {current.notes.map((note, index) => (
                    <li key={index}>{note}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
          {actionError ? (
            <Alert variant="destructive" className="mt-6">
              <AlertTitle>设置没有保存上</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          ) : null}

          <div className="mt-6 flex flex-col gap-5">
            {GROUPS.map((group, groupIndex) => (
              <Card key={group.title}>
                <CardHeader>
                  <CardTitle className="text-base">{group.title}</CardTitle>
                  {group.description ? <CardDescription>{group.description}</CardDescription> : null}
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
                    {group.fields.map((field) => {
                      const id = `setting-${field.path.replace(/\./g, "-")}`;
                      const raw = form[field.path];
                      if (field.kind === "bool") {
                        return (
                          <label
                            key={field.path}
                            htmlFor={id}
                            className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm"
                          >
                            <span>{field.label}</span>
                            <input
                              id={id}
                              type="checkbox"
                              checked={Boolean(raw)}
                              onChange={(event) => updateField(field.path, event.target.checked)}
                              className="size-4 accent-[var(--primary)]"
                            />
                          </label>
                        );
                      }
                      return (
                        <div key={field.path} className="flex flex-col gap-1.5">
                          <Label htmlFor={id} className="text-xs text-muted-foreground">
                            {field.label}
                          </Label>
                          {field.kind === "select" ? (
                            <Select
                              value={String(raw ?? "")}
                              onValueChange={(value) => updateField(field.path, value)}
                            >
                              <SelectTrigger id={id} aria-label={field.label}>
                                <SelectValue placeholder="请选择" />
                              </SelectTrigger>
                              <SelectContent>
                                {(field.options ?? []).map((option) => (
                                  <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input
                              id={id}
                              type={field.kind === "number" ? "number" : "text"}
                              step={field.kind === "number" ? "any" : undefined}
                              value={String(raw ?? "")}
                              placeholder={field.placeholder}
                              onChange={(event) => updateField(field.path, event.target.value)}
                              className={field.kind === "number" ? "font-mono" : undefined}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {groupIndex === GROUPS.length - 1 ? (
                    <fieldset className="flex flex-col gap-2 rounded-md border border-border px-3 py-2">
                      <legend className="px-1 text-xs text-muted-foreground">周几提醒</legend>
                      <div className="flex flex-wrap gap-3">
                        {WEEKDAYS.map(({ d, label }) => {
                          const checked = remindDays
                            .split(/[,，\s]+/)
                            .map((part) => Number(part))
                            .includes(d);
                          const id = `setting-remind-day-${d}`;
                          return (
                            <label key={d} htmlFor={id} className="flex cursor-pointer items-center gap-1.5 text-sm">
                              <input
                                id={id}
                                type="checkbox"
                                checked={checked}
                                onChange={() => updateField("plan.remindDays", toggleRemindDay(remindDays, d))}
                                className="size-4 accent-[var(--primary)]"
                              />
                              周{label}
                            </label>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-muted-foreground">一个都不选时按每天提醒处理。</p>
                    </fieldset>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="sticky bottom-0 z-20 mt-6 flex flex-wrap items-center gap-3 border-t border-border bg-background/95 py-3 backdrop-blur">
            <Button onClick={() => void handleSave()} disabled={saving || resetting}>
              {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
              {saving ? "保存中…" : "保存"}
            </Button>
            <Button variant="outline" onClick={() => void handleReset()} disabled={saving || resetting}>
              {resetting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
              {resetting ? "恢复中…" : "恢复默认"}
            </Button>
            <span className="text-xs text-muted-foreground">改完立即生效，不用重启</span>
          </div>

          <div className="mt-6 grid gap-5 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">导出</CardTitle>
                <CardDescription>把全部话题导成一份文件。</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" asChild>
                  <a href={exportDownloadUrl("md")} download>
                    <Download aria-hidden="true" />
                    Markdown
                  </a>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <a href={exportDownloadUrl("anki")} download>
                    <Download aria-hidden="true" />
                    Anki 卡片
                  </a>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">外观与向导</CardTitle>
                <CardDescription>主题会记住你的选择；向导可以随时重看。</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-2" role="group" aria-label="主题">
                  {THEME_OPTIONS.map(({ mode, label, icon: Icon }) => (
                    <Button
                      key={mode}
                      type="button"
                      size="sm"
                      variant={themeMode === mode ? "default" : "outline"}
                      aria-pressed={themeMode === mode}
                      onClick={() => setTheme(mode)}
                    >
                      <Icon aria-hidden="true" />
                      {label}
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => setTourOpen(true)}>
                    <Compass aria-hidden="true" />
                    重看使用向导
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="mt-6 flex flex-col gap-5">
            <SlotSettings />
            <AccountCard />
            <ImportCard />
          </div>
        </>
      )}

    </main>
  );
}

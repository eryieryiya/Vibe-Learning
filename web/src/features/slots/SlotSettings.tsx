import { useEffect, useState } from "react";
import { CalendarClock, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiErrorMessage } from "@/lib/api/client";
import { calendarUrl, getSlots, saveSlots, type StudySlot } from "@/lib/api/loop";
import { cn } from "@/lib/utils";

const DAYS = ["日", "一", "二", "三", "四", "五", "六"];

function newSlot(): StudySlot {
  return { id: `s${Date.now().toString(36)}`, weekday: 1, time: "20:00", minutes: 25 };
}

/** 设置页：自学时段（每周固定时间 + 固定时长） */
export function SlotSettings() {
  const [slots, setSlots] = useState<StudySlot[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    getSlots().then(
      (res) => {
        setSlots(res.slots ?? []);
        setLoaded(true);
      },
      () => setLoaded(true),
    );
  }, []);

  const update = (index: number, patch: Partial<StudySlot>) => {
    setSlots((prev) => prev.map((sl, i) => (i === index ? { ...sl, ...patch } : sl)));
    setMessage("");
  };

  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await saveSlots(slots);
      setSlots(res.slots ?? []);
      setMessage("已保存。到点首页会排出当天内容；订阅地址也可以用。");
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5 text-base">
          <CalendarClock aria-hidden="true" className="size-4 text-brand" />
          自学时段
        </CardTitle>
        <CardDescription>
          给自学留出固定的时间和内容：每周到点，首页会列出到期重建、一个新问题与是否讲一遍。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {!loaded ? (
          <p className="text-sm text-muted-foreground">正在读取时段…</p>
        ) : slots.length === 0 ? (
          <p className="text-sm text-muted-foreground">还没有时段。加一个，例如周一 20:00 · 25 分钟。</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {slots.map((sl, index) => (
              <li key={sl.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card p-2">
                <div className="flex items-center gap-1" role="group" aria-label="星期">
                  {DAYS.map((d, wd) => (
                    <button
                      key={wd}
                      type="button"
                      aria-pressed={sl.weekday === wd}
                      onClick={() => update(index, { weekday: wd })}
                      className={cn(
                        "size-7 rounded-full border text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        sl.weekday === wd
                          ? "border-primary bg-accent text-brand"
                          : "border-border text-muted-foreground hover:bg-accent/60",
                      )}
                    >
                      {d}
                    </button>
                  ))}
                </div>
                <Input
                  type="time"
                  value={sl.time}
                  aria-label="开始时间"
                  onChange={(e) => update(index, { time: e.target.value })}
                  className="h-8 w-28 font-mono text-xs"
                />
                <Input
                  type="number"
                  min={10}
                  max={120}
                  value={sl.minutes}
                  aria-label="分钟数"
                  onChange={(e) => update(index, { minutes: Number(e.target.value) || 25 })}
                  className="h-8 w-20 font-mono text-xs"
                />
                <span className="text-xs text-muted-foreground">分钟</span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="删除这个时段"
                  onClick={() => {
                    setSlots((prev) => prev.filter((_, i) => i !== index));
                    setMessage("");
                  }}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setSlots((prev) => [...prev, newSlot()])}>
            <Plus aria-hidden="true" />
            加一个时段
          </Button>
          <Button size="sm" onClick={() => void save()} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {busy ? "保存中…" : "保存时段"}
          </Button>
          <a
            href={calendarUrl()}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-brand underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            日历订阅（.ics）
          </a>
        </div>
        {message ? <p className="text-xs text-brand">{message}</p> : null}
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

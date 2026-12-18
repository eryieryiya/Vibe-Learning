import { useRef, useState } from "react";
import { Loader2, LogOut, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiErrorMessage } from "@/lib/api/client";
import { authLogout, authRegister } from "@/lib/api/auth";
import { importZip } from "@/lib/api/loop";
import { useAuthStore } from "@/stores/auth";

/** 设置页：账号（游客升级 / 退出） */
export function AccountCard() {
  const mode = useAuthStore((s) => s.mode);
  const user = useAuthStore((s) => s.user);
  const quota = useAuthStore((s) => s.quota);
  const setUser = useAuthStore((s) => s.setUser);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"register" | "logout" | null>(null);
  const [error, setError] = useState("");

  if (mode === "local") {
    return null;
  }

  if (!user) return null;

  async function upgrade() {
    if (busy) return;
    setBusy("register");
    setError("");
    try {
      const res = await authRegister(email.trim(), password);
      if (!res.ok || !res.user) {
        setError(res.message || "没有注册成功");
        return;
      }
      setUser(res.user, res.quota ?? null);
      setPassword("");
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function logout() {
    setBusy("logout");
    try {
      await authLogout();
    } catch {
      /* 退出失败也刷新回登录页 */
    }
    window.location.reload();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">账号</CardTitle>
        <CardDescription>登录后数据按账号存放，换设备用同一个账号就能接着学。</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {user.guest ? (
          <>
            <p className="text-sm">
              现在是游客
              {quota ? (
                <span className="text-muted-foreground">
                  （今天已生成 {quota.used} / {quota.limit} 次）
                </span>
              ) : null}
              。填邮箱和口令即可认领当前记录。
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="acc-email">邮箱</Label>
                <Input
                  id="acc-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="acc-pass">口令</Label>
                <Input
                  id="acc-pass"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="至少 6 位"
                />
              </div>
              <Button onClick={() => void upgrade()} disabled={busy !== null || email.trim() === "" || password === ""}>
                {busy === "register" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                注册并认领
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              已登录：<span className="font-medium">{user.email}</span>
              {quota ? (
                <span className="text-muted-foreground">
                  · 今天已生成 {quota.used} / {quota.limit} 次
                </span>
              ) : null}
            </p>
            <Button variant="outline" size="sm" onClick={() => void logout()} disabled={busy === "logout"}>
              <LogOut aria-hidden="true" />
              退出登录
            </Button>
          </div>
        )}
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      const idx = text.indexOf(",");
      resolve(idx >= 0 ? text.slice(idx + 1) : text);
    };
    reader.onerror = () => reject(new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

/** 设置页：导入本项目导出的备份 zip */
export function ImportCard() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function pick(file: File | null) {
    if (!file || busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const b64 = await readBase64(file);
      const res = await importZip(b64);
      if (!res.ok) {
        setError(res.message || "导入失败");
        return;
      }
      const c = res.imported ?? {};
      setMessage(
        `已导入：话题 ${c.topics ?? 0}、概念 ${c.concepts ?? 0}、课程 ${c.courses ?? 0}、笔记 ${c.notes ?? 0}。刷新页面后可见。`,
      );
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">导入本地数据</CardTitle>
        <CardDescription>把本项目导出的备份 zip 导入当前账号（只认 topics/concepts/courses/notes）。</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <input
          ref={inputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          aria-label="选择备份 zip"
          onChange={(e) => void pick(e.target.files?.[0] ?? null)}
        />
        <div>
          <Button variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
            {busy ? "导入中…" : "选择备份 zip"}
          </Button>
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

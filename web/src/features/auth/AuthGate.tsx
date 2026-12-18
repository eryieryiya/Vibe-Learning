import { useEffect, useState, type ReactNode } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiErrorMessage } from "@/lib/api/client";
import { authGuest, authLogin, authMe, authRegister } from "@/lib/api/auth";
import { useAuthStore } from "@/stores/auth";

type Phase = "checking" | "ready" | "login";

/**
 * 账号闸门：
 * - /api/auth/me 返回 auth=false（本地模式）或已登录 → 直接进入应用；
 * - auth=true 且未登录 → 显示登录/注册/游客页；
 * - 运行中任意接口返回 401 → 通过 window 事件切回登录页。
 * 本地模式（测试与旧部署）不弹任何东西。
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("checking");
  const setUser = useAuthStore((s) => s.setUser);

  useEffect(() => {
    let alive = true;
    authMe().then(
      (res) => {
        if (!alive) return;
        if (!res.auth) {
          setPhase("ready");
          return;
        }
        if (res.user) {
          setUser(res.user, res.quota ?? null);
          setPhase("ready");
        } else {
          setUser(null);
          setPhase("login");
        }
      },
      () => {
        // 没有后端 / 测试环境：按本地模式放行
        if (alive) setPhase("ready");
      },
    );
    const onNeedLogin = () => setPhase("login");
    window.addEventListener("vibe:auth-required", onNeedLogin);
    return () => {
      alive = false;
      window.removeEventListener("vibe:auth-required", onNeedLogin);
    };
  }, [setUser]);

  if (phase === "checking") {
    return (
      <div role="status" className="flex min-h-dvh items-center justify-center text-sm text-muted-foreground">
        正在打开…
      </div>
    );
  }

  if (phase === "login") {
    return <LoginScreen onReady={() => setPhase("ready")} />;
  }

  return <>{children}</>;
}

function LoginScreen({ onReady }: { onReady: () => void }) {
  const setUser = useAuthStore((s) => s.setUser);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"guest" | "login" | "register" | null>(null);
  const [error, setError] = useState("");

  const finish = (user: { id: string; email: string; guest: boolean; admin?: boolean } | undefined, quota?: { used: number; limit: number }) => {
    if (!user) return;
    setUser(user, quota ?? null);
    onReady();
  };

  const run = (kind: "guest" | "login" | "register") => {
    setError("");
    setBusy(kind);
    const req =
      kind === "guest"
        ? authGuest()
        : kind === "login"
          ? authLogin(email.trim(), password)
          : authRegister(email.trim(), password);
    req.then(
      (res) => {
        setBusy(null);
        if (!res.ok || !res.user) {
          setError(res.message || "没有成功，稍后再试");
          return;
        }
        finish(res.user, res.quota);
      },
      (err: unknown) => {
        setBusy(null);
        setError(apiErrorMessage(err));
      },
    );
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-1 flex items-center gap-2 text-brand">
            <Sparkles aria-hidden="true" className="size-5" />
            <span className="font-mono text-xs tracking-wide">Vibe-Learning</span>
          </div>
          <CardTitle className="font-serif text-2xl">问一句，边讲边画</CardTitle>
          <CardDescription>先看图、再讲透，然后闭卷重建、讲给别人听；按固定时段回来看。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="auth-email">邮箱</Label>
            <Input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="auth-pass">口令</Label>
            <Input
              id="auth-pass"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 6 位"
              onKeyDown={(e) => {
                if (e.key === "Enter") run("login");
              }}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => run("login")} disabled={busy !== null || email.trim() === "" || password === ""}>
              {busy === "login" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              登录
            </Button>
            <Button
              variant="outline"
              onClick={() => run("register")}
              disabled={busy !== null || email.trim() === "" || password === ""}
            >
              {busy === "register" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              注册并登录
            </Button>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            或者
            <span className="h-px flex-1 bg-border" />
          </div>
          <Button variant="outline" onClick={() => run("guest")} disabled={busy !== null}>
            {busy === "guest" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            先当游客试试（每天 3 次生成）
          </Button>
          <p className="text-xs text-muted-foreground">
            游客记录保存在这台服务器上，之后可以用邮箱注册把它认领。
          </p>
        </CardContent>
      </Card>
    </main>
  );
}

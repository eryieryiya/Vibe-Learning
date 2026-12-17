import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";

/** 404：给出回首页与去旧版页面的入口 */
export default function NotFoundPage() {
  const location = useLocation();

  return (
    <main className="page-fade mx-auto flex w-full max-w-xl flex-col items-start gap-4 px-6 py-page">
      <p className="font-mono text-xs text-muted-foreground">404</p>
      <h1 className="text-2xl">没有这个页面</h1>
      <p className="text-sm text-muted-foreground">
        找不到 <code className="font-mono text-foreground">{location.pathname}</code>
        。可以回首页继续，或者去旧版页面。
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/">回首页</Link>
        </Button>
        <Button variant="outline" asChild>
          <a href="/legacy">去旧版</a>
        </Button>
      </div>
    </main>
  );
}

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { apiErrorMessage } from "@/lib/api/client";
import { applyAgentSlots, planAgent, type AgentPlanResponse, type AgentProposal } from "@/lib/api/agent";

/** 首页「学习顾问」：模型读到期、话题、统计（只读工具），给出今晚的学习建议并展示工具轨迹；写操作须点确认 */
export function AgentCard() {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<AgentPlanResponse | null>(null);
  const [err, setErr] = useState("");
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState("");

  async function run() {
    setBusy(true);
    setErr("");
    setApplied("");
    try {
      setRes(await planAgent(""));
    } catch (e) {
      setErr(apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function apply(proposal: AgentProposal, index: number) {
    if (!proposal.slots?.length) return;
    setApplying(true);
    setErr("");
    try {
      await applyAgentSlots(proposal.slots);
      setApplied(String(index));
      setRes((prev) =>
        prev ? { ...prev, proposals: (prev.proposals ?? []).filter((_, i) => i !== index) } : prev,
      );
    } catch (e) {
      setErr(apiErrorMessage(e));
    } finally {
      setApplying(false);
    }
  }

  return (
    <section aria-labelledby="agent-heading" className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="agent-heading" className="text-base">
            学习顾问
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            模型只读你的到期、话题和统计，再给出今晚怎么学；工具调用过程可见，写操作须你确认。
          </p>
        </div>
        <Button size="sm" onClick={run} disabled={busy}>
          {busy ? "思考中…" : "帮我排今晚"}
        </Button>
      </div>
      {err ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {err}
        </p>
      ) : null}
      {res ? (
        <div className="mt-3 flex flex-col gap-2">
          <p className="text-sm leading-relaxed whitespace-pre-wrap">{res.answer}</p>
          {(res.proposals ?? []).map((p, i) => (
            <div key={i} className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2">
              <span className="text-sm">{p.title}</span>
              <Button size="sm" variant="outline" disabled={applying} onClick={() => apply(p, i)}>
                应用时段
              </Button>
            </div>
          ))}
          {applied ? <p className="text-xs text-muted-foreground">已写入学习时段，可在「今天」卡片里看到。</p> : null}
          {res.steps.length ? (
            <details className="text-xs text-muted-foreground">
              <summary>
                工具调用 {res.steps.length} 次 · {res.elapsedMs} ms
              </summary>
              <ul className="mt-1 flex flex-col gap-1">
                {res.steps.map((s, i) => (
                  <li key={i} className="break-all font-mono">
                    {s.tool} → {(s.result || "").slice(0, 120)}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

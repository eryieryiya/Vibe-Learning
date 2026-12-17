import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Link2Off, Loader2, Play, Plus, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
import { CanvasSvg } from "@/features/topic/CanvasSvg";
import { apiErrorMessage, isApiError, UPSTREAM_UNAVAILABLE } from "@/lib/api/client";
import {
  createCourse,
  getCourse,
  learnCourseNode,
  linkTopicToCourse,
  listCourses,
  unlinkTopicFromCourse,
} from "@/lib/api/courses";
import { listTopics } from "@/lib/api/topics";
import { buildCanvasModel } from "@/lib/layout";
import { MASTERY_LABEL } from "@/lib/mastery";
import { cn } from "@/lib/utils";
import type { CourseListItem, CourseNode, CourseView } from "@/types/courses";
import type { TopicListItem } from "@/types/topics";
import type { CanvasSpec, ToneKey } from "@/types/topic";
import type { Mastery } from "@/types/common";

const MASTERY_TONE: Record<Mastery, ToneKey> = {
  none: "none",
  new: "fresh",
  weak: "weak",
  learning: "learning",
  mastered: "mastered",
};

const MASTERY_VARIANT: Record<Mastery, "none" | "new" | "weak" | "learning" | "mastered"> = {
  none: "none",
  new: "new",
  weak: "weak",
  learning: "learning",
  mastered: "mastered",
};

interface ListSnapshot {
  status: "ready" | "failed";
  courses: CourseListItem[];
  message: string;
}

interface CourseSnapshot {
  key: string;
  status: "ready" | "failed";
  course: CourseView | null;
  message: string;
}

function courseSpec(course: CourseView, busyNodeId: string | null): CanvasSpec {
  const nodes = course.nodes.map((n) => ({
    id: n.id,
    label: n.label,
    plain: n.plain,
    tone: MASTERY_TONE[n.mastery] ?? "none",
    pending: Boolean(n.generating) || busyNodeId === n.id,
  }));
  return {
    title: course.title,
    summary: course.summary || course.goal || "",
    tags: [],
    quiz: [],
    nodes,
    edges: (course.edges ?? []).map((e) => ({ from: e.from, to: e.to, label: e.label })),
    steps: [
      {
        caption: "体系图",
        focus: nodes.map((n) => n.id),
        detail: "",
        points: [],
      },
    ],
  };
}

/**
 * 体系地图：体系列表、建课表单、概念依赖图（从左到右分层，边框颜色表示掌握度）、
 * 进度与建议下一步、点未学节点现生成并回链、点已学节点打开话题、绑定与解绑已有话题。
 */
export default function SystemsPage() {
  const navigate = useNavigate();
  const [listTick, setListTick] = useState(0);
  const [listSnap, setListSnap] = useState<ListSnapshot | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTick, setDetailTick] = useState(0);
  const [courseSnap, setCourseSnap] = useState<CourseSnapshot | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // 建课
  const [newTitle, setNewTitle] = useState("");
  const [newGoal, setNewGoal] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // 学节点 / 绑定
  const [busyNode, setBusyNode] = useState<{ nodeId: string; label: string; startedAt: number } | null>(null);
  const [nowMs, setNowMs] = useState(0);
  const [generatingHint, setGeneratingHint] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [topicsSnap, setTopicsSnap] = useState<TopicListItem[] | null>(null);
  const [bindTopicId, setBindTopicId] = useState("");
  const [binding, setBinding] = useState(false);
  const [unbinding, setUnbinding] = useState(false);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    listCourses({ signal: controller.signal }).then(
      (res) => {
        if (!alive) return;
        setListSnap({ status: "ready", courses: res.courses ?? [], message: "" });
      },
      (error: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setListSnap({ status: "failed", courses: [], message: apiErrorMessage(error) });
      },
    );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [listTick]);

  const detailKey = `${selectedId ?? ""}:${detailTick}`;
  useEffect(() => {
    if (!selectedId) return;
    let alive = true;
    const controller = new AbortController();
    const requestKey = detailKey;
    getCourse(selectedId, { signal: controller.signal }).then(
      (res) => {
        if (!alive) return;
        setCourseSnap({ key: requestKey, status: "ready", course: res.course ?? null, message: "" });
      },
      (error: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setCourseSnap({ key: requestKey, status: "failed", course: null, message: apiErrorMessage(error) });
      },
    );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [selectedId, detailKey]);

  const course = courseSnap && courseSnap.key === detailKey ? courseSnap.course : null;
  const courseLoading = selectedId !== null && !(courseSnap && courseSnap.key === detailKey);

  useEffect(() => {
    if (!busyNode) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [busyNode]);

  // 打开体系时拉一次话题列表（绑定已有话题用）
  useEffect(() => {
    if (!selectedId) return;
    let alive = true;
    const controller = new AbortController();
    listTopics({ signal: controller.signal }).then(
      (res) => {
        if (alive) setTopicsSnap(res.topics ?? []);
      },
      () => {
        if (alive) setTopicsSnap([]);
      },
    );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [selectedId]);

  const selectedNode = useMemo(() => {
    if (!course || !selectedNodeId) return null;
    return course.nodes.find((n) => n.id === selectedNodeId) ?? null;
  }, [course, selectedNodeId]);

  const model = useMemo(() => {
    if (!course || course.nodes.length === 0) return null;
    return buildCanvasModel(courseSpec(course, busyNode?.nodeId ?? null), {
      step: 0,
      allMode: true,
      turnFocus: null,
    });
  }, [course, busyNode]);

  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const n of course?.nodes ?? []) out[n.mastery] = (out[n.mastery] ?? 0) + 1;
    return out;
  }, [course]);

  function reloadDetail() {
    setDetailTick((n) => n + 1);
  }

  function openCourse(id: string) {
    setSelectedId(id);
    setSelectedNodeId(null);
    setTopicsSnap(null);
    setCourseSnap(null);
    setActionError(null);
    setGeneratingHint(null);
    setBindTopicId("");
  }

  function closeCourse() {
    setSelectedId(null);
    setSelectedNodeId(null);
    setTopicsSnap(null);
    setCourseSnap(null);
    setActionError(null);
    setGeneratingHint(null);
  }

  async function handleCreate() {
    const title = newTitle.trim();
    if (!title || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await createCourse({ title, goal: newGoal.trim() });
      if (res.ok === true) {
        setNewTitle("");
        setNewGoal("");
        setListTick((n) => n + 1);
        openCourse(res.course.id);
        setDetailTick((n) => n + 1);
        toast.success(`已生成体系「${res.course.title}」`, {
          description: `共 ${res.course.total} 个概念`,
        });
      } else {
        setCreateError(res.message || "生成失败");
      }
    } catch (error) {
      setCreateError(apiErrorMessage(error));
    } finally {
      setCreating(false);
    }
  }

  async function waitForNode(courseId: string, nodeId: string): Promise<string | null> {
    for (let i = 0; i < 45; i++) {
      await new Promise((resolve) => window.setTimeout(resolve, 4000));
      try {
        const res = await getCourse(courseId);
        const node = res.course?.nodes.find((n) => n.id === nodeId);
        if (node?.topicId && !node.generating) return node.topicId;
        if (node?.topicId) return node.topicId;
      } catch {
        // 继续等下一轮
      }
    }
    return null;
  }

  async function handleLearn(node: CourseNode) {
    if (!selectedId || busyNode) return;
    if (node.generating) {
      toast.info("这一节正在生成，生成完会自动打开");
      return;
    }
    setActionError(null);
    setGeneratingHint(`正在为「${node.label}」生成讲解，约 30–60 秒…`);
    setBusyNode({ nodeId: node.id, label: node.label, startedAt: Date.now() });
    setNowMs(Date.now());
    try {
      const res = await learnCourseNode({ courseId: selectedId, nodeId: node.id });
      toast.success(node.topicId ? "已打开这一节" : `「${node.label}」生成完成`);
      navigate(`/topic/${encodeURIComponent(res.topicId)}`);
    } catch (error) {
      if (isApiError(error) && error.status === 409) {
        setGeneratingHint("这一节正在生成，等它完成，完成后会自动打开…");
        const topicId = await waitForNode(selectedId, node.id);
        if (topicId) {
          toast.success("生成完成");
          navigate(`/topic/${encodeURIComponent(topicId)}`);
        } else {
          setActionError("等了 3 分钟还没好，稍后再点一次");
        }
      } else if (isApiError(error) && error.code === UPSTREAM_UNAVAILABLE) {
        setActionError("模型没给出可用结果，重试一次");
      } else {
        setActionError(apiErrorMessage(error));
      }
    } finally {
      setBusyNode(null);
      setGeneratingHint(null);
      reloadDetail();
    }
  }

  async function handleBind() {
    if (!selectedId || !selectedNode || !bindTopicId || binding) return;
    setBinding(true);
    setActionError(null);
    try {
      await linkTopicToCourse({ courseId: selectedId, nodeId: selectedNode.id, topicId: bindTopicId });
      toast.success("已绑定到该节点");
      setBindTopicId("");
      setListTick((n) => n + 1);
      reloadDetail();
    } catch (error) {
      setActionError(apiErrorMessage(error));
    } finally {
      setBinding(false);
    }
  }

  async function handleUnbind(node: CourseNode) {
    if (!node.topicId || unbinding) return;
    setUnbinding(true);
    setActionError(null);
    try {
      await unlinkTopicFromCourse({ topicId: node.topicId });
      toast.success(`已解绑「${node.label}」`);
      setListTick((n) => n + 1);
      reloadDetail();
    } catch (error) {
      setActionError(apiErrorMessage(error));
    } finally {
      setUnbinding(false);
    }
  }

  const busySeconds = busyNode ? Math.max(0, Math.floor((nowMs - busyNode.startedAt) / 1000)) : 0;
  const unboundTopics = (topicsSnap ?? []).filter((t) => {
    const used = new Set((course?.nodes ?? []).map((n) => n.topicId).filter(Boolean));
    return !used.has(t.id);
  });

  if (selectedId) {
    return (
      <main className="page-fade mx-auto w-full max-w-6xl px-6 py-page">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" size="sm" onClick={closeCourse}>
            <ArrowLeft aria-hidden="true" />
            全部体系
          </Button>
          <Button variant="outline" size="sm" onClick={reloadDetail} disabled={courseLoading}>
            <RefreshCw className={cn(courseLoading && "animate-spin")} aria-hidden="true" />
            刷新
          </Button>
        </div>

        {courseLoading ? (
          <div className="mt-6 flex flex-col gap-4" aria-busy="true">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-96" />
            <Skeleton className="h-[420px] w-full" />
          </div>
        ) : courseSnap?.status === "failed" ? (
          <Alert variant="destructive" className="mt-6">
            <AlertTitle>体系没读出来</AlertTitle>
            <AlertDescription>
              <span>{courseSnap.message}</span>
              <Button type="button" size="sm" variant="outline" onClick={reloadDetail}>
                重试
              </Button>
            </AlertDescription>
          </Alert>
        ) : course ? (
          <>
            <header className="mt-4">
              <h1 className="text-2xl">{course.title}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {course.summary || course.goal || "把一个领域拆成概念地图，按依赖顺序学"}
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <div className="flex items-center gap-3">
                  <div
                    className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-label="体系学习进度"
                    aria-valuemin={0}
                    aria-valuemax={course.total}
                    aria-valuenow={course.learned}
                  >
                    <div
                      className="h-full rounded-full bg-primary transition-[width]"
                      style={{ width: `${course.total ? Math.round((course.learned / course.total) * 100) : 0}%` }}
                    />
                  </div>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    已学 {course.learned} / {course.total}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {(["mastered", "learning", "weak", "new", "none"] as Mastery[])
                    .filter((key) => counts[key])
                    .map((key) => (
                      <span key={key} className="inline-flex items-center gap-1">
                        <Badge variant={MASTERY_VARIANT[key]}>{MASTERY_LABEL[key]}</Badge>
                        {counts[key]}
                      </span>
                    ))}
                </div>
              </div>

              <div className="mt-4 rounded-md border border-primary/25 bg-accent/50 px-3 py-2 text-sm">
                {course.next ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      建议下一步：<strong>{course.next.label}</strong>
                    </span>
                    <Button
                      size="sm"
                      onClick={() => void handleLearn(course.next as CourseNode)}
                      disabled={busyNode !== null}
                    >
                      {busyNode?.nodeId === course.next.id ? (
                        <Loader2 className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Play aria-hidden="true" />
                      )}
                      开始学
                    </Button>
                  </div>
                ) : (
                  <span className="text-brand">这张图上的概念都学过了。</span>
                )}
              </div>
            </header>

            {generatingHint ? (
              <Alert className="mt-4">
                <Loader2 className="animate-spin" aria-hidden="true" />
                <AlertTitle>正在生成</AlertTitle>
                <AlertDescription>
                  {generatingHint}
                  {busyNode ? ` 已等 ${busySeconds} 秒` : ""}
                </AlertDescription>
              </Alert>
            ) : null}
            {actionError ? (
              <Alert variant="destructive" className="mt-4">
                <AlertTitle>操作没有成功</AlertTitle>
                <AlertDescription>{actionError}</AlertDescription>
              </Alert>
            ) : null}

            <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
              <section aria-label="概念依赖图" className="rounded-md border border-border bg-card p-3">
                {model ? (
                  <div className="h-[420px] w-full md:h-[480px]">
                    <CanvasSvg
                      model={model}
                      title={`${course.title}概念依赖图`}
                      onNodeClick={(nodeId) => {
                        setSelectedNodeId(nodeId);
                        setBindTopicId("");
                        setActionError(null);
                      }}
                    />
                  </div>
                ) : (
                  <p className="p-6 text-sm text-muted-foreground">这张体系图还没有节点。</p>
                )}
                <p className="mt-2 text-xs text-muted-foreground">
                  点任意概念：已学过的可在右侧打开那篇，没学过的开始学。
                </p>
              </section>

              <aside aria-label="节点操作" className="flex flex-col gap-3">
                {selectedNode ? (
                  <Card>
                    <CardHeader>
                      <div className="flex items-start justify-between gap-2">
                        <CardTitle className="text-base">{selectedNode.label}</CardTitle>
                        <Badge variant={MASTERY_VARIANT[selectedNode.mastery]}>
                          {MASTERY_LABEL[selectedNode.mastery]}
                        </Badge>
                      </div>
                      <CardDescription>{selectedNode.plain || "没有给大白话解释。"}</CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                      {selectedNode.deps?.length ? (
                        <p className="text-xs text-muted-foreground">
                          前置：
                          {selectedNode.deps
                            .map((depId) => course.nodes.find((n) => n.id === depId)?.label ?? depId)
                            .join("、")}
                        </p>
                      ) : null}
                      {selectedNode.generating || busyNode?.nodeId === selectedNode.id ? (
                        <p className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Loader2 className="animate-spin" aria-hidden="true" />
                          这一节正在生成…
                        </p>
                      ) : selectedNode.topicId ? (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            onClick={() => navigate(`/topic/${encodeURIComponent(selectedNode.topicId as string)}`)}
                          >
                            打开话题
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={unbinding}
                            onClick={() => void handleUnbind(selectedNode)}
                          >
                            <Link2Off aria-hidden="true" />
                            {unbinding ? "解绑中…" : "解绑"}
                          </Button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            disabled={busyNode !== null}
                            onClick={() => void handleLearn(selectedNode)}
                          >
                            {busyNode?.nodeId === selectedNode.id ? (
                              <Loader2 className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Play aria-hidden="true" />
                            )}
                            {busyNode?.nodeId === selectedNode.id ? "生成中…" : "生成这一节"}
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ) : (
                  <Card>
                    <CardContent className="py-5 text-sm text-muted-foreground">
                      点图上的一个概念，这里会出现它的说明与操作。
                    </CardContent>
                  </Card>
                )}

                {selectedNode && !selectedNode.topicId && !selectedNode.generating ? (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm">绑定已有话题</CardTitle>
                      <CardDescription className="text-xs">
                        把一篇已经画好的话题绑到这个概念上。
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2">
                      {topicsSnap === null ? (
                        <Skeleton className="h-9 w-full" />
                      ) : unboundTopics.length === 0 ? (
                        <p className="text-xs text-muted-foreground">没有可绑定的话题。</p>
                      ) : (
                        <>
                          <Label htmlFor="bind-topic" className="text-xs text-muted-foreground">
                            选择话题
                          </Label>
                          <Select value={bindTopicId} onValueChange={setBindTopicId}>
                            <SelectTrigger id="bind-topic" aria-label="选择要绑定的话题">
                              <SelectValue placeholder="选择一篇话题" />
                            </SelectTrigger>
                            <SelectContent>
                              {unboundTopics.map((t) => (
                                <SelectItem key={t.id} value={t.id}>
                                  {t.title || t.question || t.id}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!bindTopicId || binding}
                            onClick={() => void handleBind()}
                          >
                            {binding ? "绑定中…" : "绑定"}
                          </Button>
                        </>
                      )}
                    </CardContent>
                  </Card>
                ) : null}
              </aside>
            </div>
          </>
        ) : null}
      </main>
    );
  }

  return (
    <main className="page-fade mx-auto w-full max-w-6xl px-6 py-page">
      <header>
        <h1 className="text-2xl">体系</h1>
        <p className="mt-1 text-sm text-muted-foreground">把一个领域拆成概念地图，按依赖顺序学。</p>
      </header>

      <section aria-labelledby="course-list-heading" className="mt-6">
        <h2 id="course-list-heading" className="text-base">
          我的体系{listSnap?.status === "ready" && listSnap.courses.length ? ` · ${listSnap.courses.length}` : ""}
        </h2>
        {!listSnap ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : listSnap.status === "failed" ? (
          <Alert variant="destructive" className="mt-3">
            <AlertTitle>体系列表没读出来</AlertTitle>
            <AlertDescription>
              <span>{listSnap.message}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setListTick((n) => n + 1)}>
                重试
              </Button>
            </AlertDescription>
          </Alert>
        ) : listSnap.courses.length === 0 ? (
          <Card className="mt-3">
            <CardContent className="py-6 text-sm text-muted-foreground">
              还没有体系。下面填一个领域建一张概念地图。
            </CardContent>
          </Card>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {listSnap.courses.map((c) => {
              const pct = c.total ? Math.round((c.learned / c.total) * 100) : 0;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    className="flex h-full w-full flex-col gap-2 rounded-md border border-border bg-card p-4 text-left transition-colors outline-none hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => openCourse(c.id)}
                  >
                    <span className="font-serif text-base font-semibold">{c.title}</span>
                    <span className="line-clamp-2 text-sm text-muted-foreground">{c.summary || "—"}</span>
                    <span className="mt-auto flex flex-col gap-1.5 pt-2">
                      <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">
                        已学 {c.learned} / {c.total}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="course-create-heading" data-tour="systems-create" className="mt-8">
        <Card>
          <CardHeader>
            <CardTitle id="course-create-heading" className="text-base">
              新建体系
            </CardTitle>
            <CardDescription>生成 8 到 16 个概念与依赖关系，通常 20 到 40 秒。</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="course-title" className="text-xs text-muted-foreground">
                领域
              </Label>
              <Input
                id="course-title"
                value={newTitle}
                onChange={(event) => setNewTitle(event.target.value)}
                placeholder="例如：TCP/IP、免疫系统、微积分入门"
                disabled={creating}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="course-goal" className="text-xs text-muted-foreground">
                想达到什么（可不填）
              </Label>
              <Input
                id="course-goal"
                value={newGoal}
                onChange={(event) => setNewGoal(event.target.value)}
                placeholder="例如：能解释一次网页请求的全过程"
                disabled={creating}
              />
            </div>
            {createError ? (
              <Alert variant="destructive">
                <AlertTitle>生成失败</AlertTitle>
                <AlertDescription>{createError}</AlertDescription>
              </Alert>
            ) : null}
            <div className="flex items-center gap-3">
              <Button onClick={() => void handleCreate()} disabled={creating || !newTitle.trim()}>
                {creating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
                {creating ? "设计中…" : "生成体系"}
              </Button>
              {creating ? (
                <span className="text-xs text-muted-foreground">模型正在拆骨架，20 到 40 秒。</span>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}

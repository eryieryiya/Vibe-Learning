/**
 * 跨域共享类型：请求错误分类、掌握度、话题记录与 spec 结构。
 * 字段名与 go/internal/api、go/internal/store 的返回体保持一致。
 */

/** ApiError 的分类：模型不可用 / 网络失败 / HTTP 业务错误 / 响应解析失败 */
export type ApiErrorKind = "upstream_unavailable" | "network" | "http" | "parse";

/** 掌握度：none 未学 / new 学过未测 / weak 薄弱 / learning 巩固中 / mastered 已掌握 */
export type Mastery = "none" | "new" | "weak" | "learning" | "mastered";

/** 节点语气：图上用不同描边区分 */
export type NodeTone = "main" | "input" | "output" | "warn";

export interface NodeNote {
  define: string;
  role: string;
  at: number;
}

export interface SpecNode {
  id: string;
  label: string;
  plain: string;
  tone?: NodeTone | string;
  rank?: number;
  order?: number;
  x?: number;
  y?: number;
  /** 追问新增的节点带它来自第几问（t2、t3…） */
  origin?: string;
  editedBy?: string;
  note?: NodeNote;
}

export interface SpecEdge {
  from: string;
  to: string;
  label: string;
}

export interface SpecStep {
  caption: string;
  focus: string[];
  detail: string;
  points: string[];
  /** 追问新增的页带它来自第几问 */
  turn?: string;
  editedBy?: string;
  /** 出处锚点：quote 为资料原文片段；verified 由服务端核对后写入 */
  anchor?: {
    sourceId?: string;
    quote?: string;
    verified?: boolean;
    reason?: string;
    /** critic 第二轮：引用是否支持本页论述（support | weak | unsupported） */
    relevance?: string;
    relevanceNote?: string;
  };
}

export interface QuizItem {
  q: string;
  a: string;
}

export interface SpecStyleInfo {
  hits: number;
  before: number;
  fixed: boolean;
  items: string[];
}

export interface TopicSpec {
  title: string;
  summary: string;
  tags: string[];
  nodes: SpecNode[];
  edges: SpecEdge[];
  steps: SpecStep[];
  quiz: QuizItem[];
  /** 前沿问题：模型给的 1–3 个「接着问」 */
  nextQuestions?: string[];
  /** 模型自述不确定的点（落库后转为疑点） */
  unsure?: unknown[];
  generating?: boolean;
  style?: SpecStyleInfo;
}

/** 模型在追问里给的补丁原文 */
export interface FollowupPatch {
  outOfScope?: boolean;
  note?: string;
  chatDetail?: string;
  addNodes?: Array<Partial<SpecNode>>;
  addEdges?: SpecEdge[];
  updateNodes?: Array<{ id: string; label?: string; plain?: string }>;
  updateSteps?: Array<{ index: number; detail: string; reason?: string }>;
  addSteps?: Array<{ caption: string; focus: string[]; detail: string; points: string[] }>;
}

export interface Turn {
  id: string;
  q: string;
  at: number;
  /** initial 首问 / patch 追问改了图 / chat 只给文字 */
  kind: "initial" | "patch" | "chat" | string;
  answer?: string;
  note?: string;
  forcedFollow?: boolean;
  patch?: FollowupPatch;
  addedNodes?: string[];
  addedSteps?: number[];
}

export interface EditEntry {
  at: number;
  /** user 手改 / rollback 回滚 / turn 追问 / doubt 疑点核查 / rewrite 换个说法 / style 润色 / meta 标题标签 */
  source?: string;
  kind?: string;
  stepIndex?: number;
  page?: number;
  before?: string;
  after?: string;
  reason?: string;
  turnId?: string;
  doubtId?: string;
  style?: string;
  changed?: Record<string, unknown>;
}

/** 模型自动评分结果 */
export interface GradeResult {
  score: number;
  verdict: string;
  covered: string[];
  missing: string[];
  correction: string;
  model: string;
  rubric: string;
  fallback?: boolean;
  elapsed: number;
}

export interface ReviewPolicy {
  algorithm?: string;
  stability?: number;
  difficulty?: number;
  retrievability?: number;
  days: number;
  ease: number;
  rubric?: string;
  round?: number;
  avg?: number;
  avgScore?: number;
  answers?: number;
}

export interface ReviewEntry {
  at: number;
  qIndex: number;
  answer: string;
  round: number;
  /** 自动评分结果；自评时为 null */
  auto: GradeResult | null;
  selfScore: number | null;
  override: boolean;
  finalScore: number;
  source: "self" | "auto" | string;
  policy?: { days?: number; ease?: number } | null;
}

export interface RecallEntry {
  at: number;
  atText: string;
  text: string;
}

export type DoubtStatus = "open" | "investigating" | "resolved" | "accepted" | "dropped";
export type DoubtSource = "model" | "critic" | "quiz" | "user" | "organize";

export interface Doubt {
  id: string;
  text: string;
  source: DoubtSource | string;
  page: number | null;
  term: string;
  status: DoubtStatus | string;
  at: number;
  resolution: string;
  by: "auto" | "user" | string;
  updatedAt?: number;
  verdict?: string;
  suggestion?: string;
  stale?: boolean;
  /** 仅 /api/doubts 列表项带这两个字段 */
  topicId?: string;
  topic?: string;
}

export interface QualityIssue {
  page: number;
  level: "fact" | "logic" | "vague" | "offtopic" | string;
  quote: string;
  problem: string;
  fix: string;
}

export interface QualityScores {
  accuracy: number | null;
  depth: number | null;
  clarity: number | null;
}

export interface QualityInfo {
  /** off 未开 / pending 核查中 / pass 已核验 / revise 已修订 / failed 核查失败 */
  status: string;
  verdict?: string;
  issues?: QualityIssue[];
  scores?: QualityScores;
  criticModel?: string;
  rubric?: string;
  revised?: boolean;
  error?: string;
  at?: number;
  dailyCheck?: { at: number; status: string; issues: number; fixed: boolean; source: string };
}

export interface TopicCourseRef {
  id: string;
  node: string;
  title: string;
}

/** /api/topic/{id} 的返回体：话题原始记录，不做字段裁剪 */
export interface TopicRecord {
  v?: number;
  id: string;
  question: string;
  createdAt: number;
  updatedAt?: number;
  tags: string[];
  spec: TopicSpec;
  turns: Turn[];
  edits: EditEntry[];
  reviews: ReviewEntry[];
  intervalDays: number;
  nextReviewAt: number;
  myNote: string;
  doubts?: Doubt[];
  recalls?: RecallEntry[];
  quality?: QualityInfo;
  course?: TopicCourseRef | null;
  generating?: boolean;
  deletedAt?: number;
  ease?: number;
  round?: number;
  policy?: ReviewPolicy | null;
  pendingRound?: { round: number; answered: number; total: number };
  scheduleLog?: Array<{ at: number; next: number; by: string }>;
  manualSchedule?: boolean;
  expandedAt?: number;
  leech?: { at: number; lapses: number };
  fsrs?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface OkResponse {
  ok: true;
}

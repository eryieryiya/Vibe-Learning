/** 设置与学习计划 */

export interface ReviewSettings {
  firstInterval: { wrong: number; partial: number; good: number };
  growth: { partial: number; good: string };
  ease: { start: number; min: number; stepPenalty: number; stepPartial: number };
  algorithm: "fsrs" | "sm2" | string;
  retention: number;
  maxInterval: number;
}

export interface GradingSettings {
  enabled: boolean;
  model: string;
  timeout: number;
  allowOverride: boolean;
}

export interface QualitySettings {
  mode: string;
  autoRevise: boolean;
  model: string;
}

export interface GenerateSettings {
  model: string;
  timeout: number;
  pages: number | "auto" | string;
}

export interface RecallSettings {
  on: boolean;
}

export interface PlanSettings {
  mode: string;
  custom: number[];
  remindOn: boolean;
  remindAt: string;
  remindDays: string;
}

export interface Settings {
  review: ReviewSettings;
  grading: GradingSettings;
  quality: QualitySettings;
  generate: GenerateSettings;
  recall: RecallSettings;
  plan: PlanSettings;
  [key: string]: unknown;
}

/** 只写要改的项：后端按组合并，未知项忽略并在 notes 里说明 */
export interface SettingsPatch {
  review?: {
    firstInterval?: Partial<ReviewSettings["firstInterval"]>;
    growth?: Partial<ReviewSettings["growth"]>;
    ease?: Partial<ReviewSettings["ease"]>;
    algorithm?: ReviewSettings["algorithm"];
    retention?: number;
    maxInterval?: number;
  };
  grading?: Partial<GradingSettings>;
  quality?: Partial<QualitySettings>;
  generate?: Partial<GenerateSettings>;
  recall?: Partial<RecallSettings>;
  plan?: Partial<PlanSettings>;
}

export interface SettingsResponse {
  settings: Settings;
  defaults: Settings;
}

export type SettingsSaveResponse =
  | { ok: true; settings: Settings; notes: string[] }
  | { ok: false; message: string };

export interface PlanResponse {
  plan: PlanSettings;
}

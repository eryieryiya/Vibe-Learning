import { apiGet, apiPost, type RequestOptions } from "@/lib/api/client";
import type {
  PlanResponse,
  SettingsPatch,
  SettingsResponse,
  SettingsSaveResponse,
} from "@/types/settings";

/** GET /api/settings：当前设置 + 内置默认值（恢复默认用） */
export function getSettings(options?: RequestOptions): Promise<SettingsResponse> {
  return apiGet<SettingsResponse>("/api/settings", options);
}

/** POST /api/settings：只发要改的分组；越界值由后端夹回并在 notes 里说明 */
export function saveSettings(
  patch: SettingsPatch,
  options?: RequestOptions,
): Promise<SettingsSaveResponse> {
  return apiPost<SettingsSaveResponse>("/api/settings", patch, options);
}

/** GET /api/plan：学习计划（节奏、提醒开关、时间、提醒日） */
export function getPlan(options?: RequestOptions): Promise<PlanResponse> {
  return apiGet<PlanResponse>("/api/plan", options);
}

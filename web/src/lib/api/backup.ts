import { apiGet, apiPost, type RequestOptions } from "@/lib/api/client";
import type {
  BackupCreateResponse,
  BackupListResponse,
  BackupRestoreRequest,
  BackupRestoreResponse,
} from "@/types/backup";

/** GET /api/backup：备份列表（vibe-YYYYMMDD-HHMMSS.zip） */
export function listBackups(options?: RequestOptions): Promise<BackupListResponse> {
  return apiGet<BackupListResponse>("/api/backup", options);
}

/** POST /api/backup：立即备份 topics / courses / notes / settings.json */
export function createBackup(options?: RequestOptions): Promise<BackupCreateResponse> {
  return apiPost<BackupCreateResponse>("/api/backup", {}, options);
}

/** POST /api/backup {action: "restore"}：恢复（同名文件覆盖，备份里没有的不删） */
export function restoreBackup(
  name: string,
  options?: RequestOptions,
): Promise<BackupRestoreResponse> {
  const body: BackupRestoreRequest = { action: "restore", name };
  return apiPost<BackupRestoreResponse>("/api/backup", body, options);
}

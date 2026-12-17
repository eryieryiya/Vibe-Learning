/** 备份：列表、立即备份、恢复 */

export interface BackupItem {
  name: string;
  size: number;
  at: number;
  /** 压缩包内各顶层目录的文件数：topics / courses / notes / settings.json */
  files: Record<string, number>;
}

export interface BackupListResponse {
  backups: BackupItem[];
}

export interface BackupCreateResponse {
  ok: true;
  name: string;
  size: number;
}

export interface BackupRestoreRequest {
  action: "restore";
  name: string;
}

export interface BackupRestoreResponse {
  ok: true;
  name: string;
  restored: { topics: number; courses: number; notes: number; settings: number };
}

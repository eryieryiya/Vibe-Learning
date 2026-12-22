import { apiGet, apiPost, type RequestOptions } from "./client";

/** 后台管理接口：仅管理员（账号模式下）可用 */

export interface AdminOverview {
  ok: boolean;
  version: string;
  model: string;
  uptimeSec: number;
  users: { total: number; guests: number; registered: number; admins: number; disabled: number };
  topics: number;
  reports: number;
  today: { generations: number; activeUsers: number };
  usage7: Array<{ day: string; total: number; active: number }>;
  db?: {
    enabled: boolean;
    file?: string;
    sizeBytes?: number;
    sqliteVersion?: string;
    schemaVersion?: number;
    total?: number;
    today?: number;
    byKind?: Array<{ kind: string; count: number }>;
    counts?: Record<string, number>;
  };
}

export interface AdminUser {
  id: string;
  email: string;
  guest: boolean;
  admin: boolean;
  disabled: boolean;
  createdAt: number;
  topics: number;
  usageToday: number;
  quotaLimit?: number;
  quotaOverride?: number;
}

export interface AdminUsersResponse {
  ok: boolean;
  users: AdminUser[];
  total: number;
  self: string;
}

export type AdminUserAction = "disable" | "enable" | "promote" | "demote" | "delete" | "quota";

export interface AdminReport {
  at?: number;
  uid?: string;
  kind?: string;
  topicId?: string;
  page?: number;
  reason?: string;
  detail?: string;
}

export interface AdminAuditEntry {
  at?: number;
  admin?: string;
  action?: string;
  target?: string;
  detail?: string;
}

export interface AdminUsageDay {
  day: string;
  total: number;
  active: number;
}

export function getAdminOverview(options?: RequestOptions): Promise<AdminOverview> {
  return apiGet<AdminOverview>("/api/admin/overview", options);
}

export function listAdminUsers(q: string, options?: RequestOptions): Promise<AdminUsersResponse> {
  const query = q.trim() === "" ? undefined : { q: q.trim() };
  return apiGet<AdminUsersResponse>("/api/admin/users", { ...options, query });
}

export function adminUserAction(
  id: string,
  action: AdminUserAction,
  extra?: Record<string, unknown>,
  options?: RequestOptions,
): Promise<{ ok: boolean; action?: string; message?: string }> {
  return apiPost("/api/admin/users", { ...(extra ?? {}), id, action }, options);
}

export function getAdminReports(options?: RequestOptions): Promise<{ ok: boolean; reports: AdminReport[] }> {
  return apiGet("/api/admin/reports", options);
}

export function getAdminUsage(options?: RequestOptions): Promise<{ ok: boolean; days: AdminUsageDay[] }> {
  return apiGet("/api/admin/usage", { ...options, query: { days: 14 } });
}

export function getAdminAudit(options?: RequestOptions): Promise<{ ok: boolean; entries: AdminAuditEntry[] }> {
  return apiGet("/api/admin/audit", options);
}

export interface AdminSourceRow {
  id: string;
  uid: string;
  owner: string;
  title: string;
  kind: string;
  chars: number;
  origin?: string;
  extractor?: string;
  createdAt: number;
  preview?: string;
}

export interface AdminSourcesResponse {
  ok: boolean;
  total: number;
  shown: number;
  q: string;
  summary: { byKind: Record<string, number>; chars: number; users: number; kinds: number };
  topUsers: Array<{ uid: string; owner: string; count: number; chars: number }>;
  sources: AdminSourceRow[];
}

export function getAdminSources(q: string, options?: RequestOptions): Promise<AdminSourcesResponse> {
  const query = q.trim() === "" ? undefined : { q: q.trim() };
  return apiGet<AdminSourcesResponse>("/api/admin/sources", { ...options, query });
}

export interface AdminQuotaDefaults {
  guest: number;
  user: number;
  ipGen: number;
  dailyCap: number;
}

export interface AdminQuotaUser {
  id: string;
  email: string;
  guest: boolean;
  admin: boolean;
  disabled: boolean;
  used: number;
  limit: number;
  quotaOverride: number;
}

export interface AdminQuota {
  ok: boolean;
  defaults: AdminQuotaDefaults;
  today: { total: number; active: number };
  users: AdminQuotaUser[];
}

export function getAdminQuota(options?: RequestOptions): Promise<AdminQuota> {
  return apiGet<AdminQuota>("/api/admin/quota", options);
}

export function setAdminQuota(
  body: Partial<AdminQuotaDefaults>,
  options?: RequestOptions,
): Promise<{ ok: boolean; defaults: AdminQuotaDefaults }> {
  return apiPost("/api/admin/quota", body, options);
}

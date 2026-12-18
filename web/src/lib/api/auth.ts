import { apiGet, apiPost } from "./client";

export interface AuthUser {
  id: string;
  email: string;
  guest: boolean;
  admin?: boolean;
  disabled?: boolean;
}

export interface Quota {
  used: number;
  limit: number;
}

export interface AuthMeResponse {
  auth: boolean;
  user: AuthUser | null;
  quota?: Quota;
}

export interface AuthActionResponse {
  ok: boolean;
  user?: AuthUser;
  quota?: Quota;
  error?: string;
  message?: string;
}

/** GET /api/auth/me：auth=false 表示本地模式（不需要登录） */
export function authMe(): Promise<AuthMeResponse> {
  return apiGet<AuthMeResponse>("/api/auth/me");
}

/** POST /api/auth/guest：一键游客 */
export function authGuest(): Promise<AuthActionResponse> {
  return apiPost<AuthActionResponse>("/api/auth/guest", {});
}

export function authRegister(email: string, password: string): Promise<AuthActionResponse> {
  return apiPost<AuthActionResponse>("/api/auth/register", { email, password });
}

export function authLogin(email: string, password: string): Promise<AuthActionResponse> {
  return apiPost<AuthActionResponse>("/api/auth/login", { email, password });
}

export function authLogout(): Promise<{ ok: boolean }> {
  return apiPost<{ ok: boolean }>("/api/auth/logout", {});
}

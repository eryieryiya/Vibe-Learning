import { apiErrorMessage, isApiError } from "@/lib/api/client";

/** 接口报错：优先用后端给的错误码（有时是中文原因），其次才是通用文案 */
export function readableError(error: unknown): string {
  if (isApiError(error) && error.kind === "http" && error.code && error.message === "请求有误，后端没有接受") {
    return error.code;
  }
  return apiErrorMessage(error);
}

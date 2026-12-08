import { problem } from "./commands.js";

// One place for user-visible problem text. The Web shows `detail`; tests and clients branch on `code`.
const titles: Record<number, string> = {
  400: "请求无效",
  401: "需要登录",
  403: "没有权限",
  404: "未找到",
  409: "状态冲突",
  412: "内容已变化",
  413: "内容过大",
  415: "格式不支持",
  422: "输入有误",
  428: "缺少版本信息",
  429: "请求过于频繁",
  500: "服务器错误",
  503: "服务暂不可用",
};

const details: Record<string, string> = {
  validation_error: "请求参数无效",
  internal_error: "请求失败，请稍后重试",
  unauthenticated: "请先登录",
  forbidden: "没有权限执行此操作",
  revision_mismatch: "内容已被修改，请刷新后重试",
  if_match_required: "缺少版本信息，请刷新后重试",
  idempotency_key_required: "请求缺少幂等键",
  idempotency_key_reused: "同一请求键对应了不同内容",
  conflict: "与现有记录冲突，请刷新后重试",
  rate_limited: "操作过于频繁，请稍后再试",
};

const SQL_STATE = /^[0-9A-Z]{5}$/;

function problemFor(request: any, status: number, code: string, detail?: string, extra: Record<string, unknown> = {}) {
  return problem(request, status, titles[status] ?? (status >= 500 ? titles[500]! : titles[400]!), details[code] ?? detail ?? titles[status] ?? "请求失败", code, extra);
}

export function sendProblem(request: any, reply: any, status: number, code: string, detail?: string) {
  return reply.status(status).type("application/problem+json").send(problemFor(request, status, code, detail));
}

/** Maps any thrown error to an RFC 9457 problem. Routes throw `failure(status, code, detail)`; `failure` may carry a safe `extra` object. */
export function errorProblem(request: any, error: any) {
  const extra = error?.extra && typeof error.extra === "object" && !Array.isArray(error.extra) ? error.extra : {};
  if (error.validation) return problemFor(request, 422, "validation_error");
  if (typeof error.statusCode !== "number" && typeof error.code === "string" && SQL_STATE.test(error.code)) {
    if (error.code === "40P01" || error.code === "40001") return problemFor(request, 409, "conflict");
    if (error.code === "23505" || error.code === "23503") return problemFor(request, 409, "conflict");
    return problemFor(request, 500, "internal_error");
  }
  const status = typeof error.statusCode === "number" ? error.statusCode : 500;
  // Only explicit `failure(5xx, code, detail)` keeps its code and detail; anything else is a generic internal error.
  const explicit = typeof error.statusCode === "number" && typeof error.code === "string" && !error.code.startsWith("FST_");
  if (status >= 500 && status !== 503) return explicit ? problemFor(request, 500, error.code, error.message, extra) : problemFor(request, 500, "internal_error");
  if (status === 429) return problemFor(request, 429, "rate_limited");
  const code = typeof error.code === "string" ? error.code : "request_failed";
  return problemFor(request, status, code, error.message, extra);
}

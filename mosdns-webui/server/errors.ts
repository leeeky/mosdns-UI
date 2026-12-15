// ============================================================
// Service Error Types — 统一服务层错误语义
// ============================================================
//
// 错误码分类：
//   NOT_CONFIGURED  → 404  功能未配置（不算系统故障，前端应展示空状态/引导配置）
//   VALIDATION_ERROR → 400  客户端输入不合法
//   SYSTEM_ERROR    → 500  系统故障（命令失败、文件读写异常等）
//   IFRELOAD_FAILED → 500  网络配置应用失败
//   NOT_FOUND       → 404  资源不存在
//   NOT_IMPLEMENTED → 501  功能尚未实现
// ============================================================

export type ErrorCode =
  | "NOT_CONFIGURED"
  | "VALIDATION_ERROR"
  | "SYSTEM_ERROR"
  | "IFRELOAD_FAILED"
  | "NOT_FOUND"
  | "NOT_IMPLEMENTED"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "CONFLICT";

const STATUS_MAP: Record<ErrorCode, number> = {
  NOT_CONFIGURED: 404,
  VALIDATION_ERROR: 400,
  SYSTEM_ERROR: 500,
  IFRELOAD_FAILED: 500,
  NOT_FOUND: 404,
  NOT_IMPLEMENTED: 501,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  CONFLICT: 409,
};

export class ServiceError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly isServiceError = true;

  constructor(code: ErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ServiceError";
    this.code = code;
    this.statusCode = STATUS_MAP[code];
  }
}

export function isServiceError(err: unknown): err is ServiceError {
  return err instanceof ServiceError;
}

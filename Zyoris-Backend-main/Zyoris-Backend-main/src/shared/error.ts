export const ErrorCode = {
  INTERNAL_ERROR:                "INTERNAL_ERROR",
  NOT_FOUND:                     "NOT_FOUND",
  VALIDATION_ERROR:              "VALIDATION_ERROR",
  BAD_REQUEST:                   "BAD_REQUEST",
  UNAUTHORIZED:                  "UNAUTHORIZED",
  INVALID_TOKEN:                 "INVALID_TOKEN",
  TOKEN_EXPIRED:                 "TOKEN_EXPIRED",
  FORBIDDEN:                     "FORBIDDEN",
  ORGANIZATION_REQUIRED:         "ORGANIZATION_REQUIRED",
  INSUFFICIENT_ROLE:             "INSUFFICIENT_ROLE",
  USER_NOT_FOUND:                "USER_NOT_FOUND",
  EMAIL_ALREADY_EXISTS:          "EMAIL_ALREADY_EXISTS",
  INVALID_CREDENTIALS:           "INVALID_CREDENTIALS",
  INVALID_REFRESH_TOKEN:         "INVALID_REFRESH_TOKEN",
  ORGANIZATION_NOT_FOUND:        "ORGANIZATION_NOT_FOUND",
  ORGANIZATION_ALREADY_EXISTS:   "ORGANIZATION_ALREADY_EXISTS",
  SLUG_ALREADY_EXISTS:           "SLUG_ALREADY_EXISTS",
  LEAD_NOT_FOUND:                "LEAD_NOT_FOUND",
  LEAD_DUPLICATE:                "LEAD_DUPLICATE",
  ASSIGNEE_NOT_IN_ORG:           "ASSIGNEE_NOT_IN_ORG",
  DB_UNIQUE_CONSTRAINT:          "DB_UNIQUE_CONSTRAINT",
  DB_RECORD_NOT_FOUND:           "DB_RECORD_NOT_FOUND",
  DB_FOREIGN_KEY:                "DB_FOREIGN_KEY",
  RATE_LIMIT_EXCEEDED:           "RATE_LIMIT_EXCEEDED",
  INTEGRATION_DISABLED:          "INTEGRATION_DISABLED",
  INTEGRATION_AUTH_FAILED:       "INTEGRATION_AUTH_FAILED",
  EXTERNAL_API_ERROR:            "EXTERNAL_API_ERROR",
  EXTERNAL_API_TIMEOUT:          "EXTERNAL_API_TIMEOUT",
  DUPLICATE_EXTERNAL_LEAD:       "DUPLICATE_EXTERNAL_LEAD",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    code: ErrorCode,
    message: string,
    statusCode = 500,
    details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = true;
    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message: string, details?: unknown) {
    return new AppError(ErrorCode.BAD_REQUEST, message, 400, details);
  }

  static unauthorized(message = "Authentication required") {
    return new AppError(ErrorCode.UNAUTHORIZED, message, 401);
  }

  static forbidden(message = "You do not have permission to perform this action") {
    return new AppError(ErrorCode.FORBIDDEN, message, 403);
  }

  static notFound(message = "Resource not found", code: ErrorCode = ErrorCode.NOT_FOUND) {
    return new AppError(code, message, 404);
  }

  static conflict(message: string, code: ErrorCode = ErrorCode.DB_UNIQUE_CONSTRAINT) {
    return new AppError(code, message, 409);
  }

  static internal(message = "An unexpected error occurred") {
    return new AppError(ErrorCode.INTERNAL_ERROR, message, 500);
  }

  static rateLimitExceeded(retryAfterSeconds?: number) {
    return new AppError(
      ErrorCode.RATE_LIMIT_EXCEEDED,
      "Too many requests. Please slow down and try again.",
      429,
      retryAfterSeconds ? { retryAfter: retryAfterSeconds } : undefined,
    );
  }

  static integrationAuthFailed(integration: string) {
    return new AppError(
      ErrorCode.INTEGRATION_AUTH_FAILED,
      `Authentication failed for integration: ${integration}.`,
      401,
    );
  }

  static integrationDisabled(integration: string) {
    return new AppError(
      ErrorCode.INTEGRATION_DISABLED,
      `Integration "${integration}" is currently disabled.`,
      403,
    );
  }

  static externalApi(provider: string, message: string, details?: unknown) {
    return new AppError(
      ErrorCode.EXTERNAL_API_ERROR,
      `External API error [${provider}]: ${message}`,
      502,
      details,
    );
  }

  static externalApiTimeout(provider: string, timeoutMs: number) {
    return new AppError(
      ErrorCode.EXTERNAL_API_TIMEOUT,
      `External API [${provider}] timed out after ${timeoutMs}ms.`,
      504,
      { provider, timeoutMs },
    );
  }
}
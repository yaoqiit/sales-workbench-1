export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function validationError(
  field: string,
  message: string,
  details?: Record<string, unknown>,
): AppError {
  return new AppError(400, 'VALIDATION_ERROR', message, { field, ...details });
}

export function notFoundError(message: string, details?: Record<string, unknown>): AppError {
  return new AppError(404, 'NOT_FOUND', message, details);
}

export function businessRuleError(
  code: string,
  message: string,
  details?: Record<string, unknown>,
): AppError {
  return new AppError(409, code, message, details);
}

export function unauthorizedError(code: string, message: string): AppError {
  return new AppError(401, code, message);
}

import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { sendError } from '../utils/response';

export class AppError extends Error {
  statusCode: number;
  errors?: { field: string; message: string }[];

  constructor(message: string, statusCode: number, errors?: { field: string; message: string }[]) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction) {
  // body-parser rejects bad payloads before any route handler runs.
  const bodyError = err as Error & { type?: string };
  if (bodyError.type === 'entity.parse.failed') {
    return sendError(res, 'Request body is not valid JSON', 400);
  }
  if (bodyError.type === 'entity.too.large') {
    return sendError(res, 'Request body is too large', 413);
  }

  if (err instanceof ZodError) {
    return sendError(
      res,
      'Validation failed',
      400,
      err.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }))
    );
  }

  if (err instanceof AppError) {
    return sendError(res, err.message, err.statusCode, err.errors);
  }

  console.error('Unhandled error:', err);
  return sendError(res, 'Internal server error', 500);
}

import type { NextFunction, Request, Response } from 'express'
import { ZodError } from 'zod'
import { logger } from '../config/logger.js'
import { captureException } from '../config/sentry.js'
import { ApiError } from '../utils/ApiError.js'
import { env } from '../config/env.js'

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`, { code: 'NOT_FOUND' }))
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId ?? 'unknown'

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: 'Validation failed',
      code: 'VALIDATION_ERROR',
      errors: err.issues.map((issue) => ({
        field: issue.path.join('.') || undefined,
        message: issue.message,
      })),
      requestId,
    })
    return
  }

  if (err instanceof ApiError) {
    if (!err.isOperational || err.statusCode >= 500) {
      logger.error({ err, requestId }, err.message)
    } else {
      logger.warn({ err: { code: err.code, message: err.message }, requestId }, err.message)
    }

    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      code: err.code,
      errors: err.errors,
      requestId,
    })
    return
  }

  logger.error({ err, requestId }, 'Unhandled error')
  captureException(err, { requestId, path: req.path })

  res.status(500).json({
    success: false,
    message: env.isProd ? 'Internal server error' : errorMessage(err),
    code: 'INTERNAL_ERROR',
    requestId,
  })
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Internal server error'
}

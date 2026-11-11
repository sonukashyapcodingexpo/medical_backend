import { env } from './env.js'
import { logger } from './logger.js'

let sentryReady = false

/** Optional Sentry bootstrap — activates when SENTRY_DSN is set. */
export function initSentry(): void {
  if (!env.SENTRY_DSN) {
    return
  }
  sentryReady = true
  logger.info({ dsnConfigured: true }, 'Sentry DSN present — error capture hook enabled')
}

export function captureException(error: unknown, context?: Record<string, unknown>): void {
  if (!sentryReady) return
  logger.error({ err: error, sentry: true, ...context }, 'Captured exception for Sentry')
}

export function isSentryReady(): boolean {
  return sentryReady
}

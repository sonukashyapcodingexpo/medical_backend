import pino from 'pino'
import { env } from './env.js'

const redactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'password',
  'passwordHash',
  'refreshToken',
  'accessToken',
  'token',
  'pan',
  'bankAccount',
  'governmentIdNumber',
]

export const logger = pino({
  level: env.LOG_LEVEL,
  name: env.APP_NAME,
  redact: {
    paths: redactPaths,
    censor: '[Redacted]',
  },
  transport:
    env.NODE_ENV === 'development' && !env.isTest
      ? {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:standard' },
        }
      : undefined,
})

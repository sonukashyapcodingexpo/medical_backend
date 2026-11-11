import { createRequire } from 'node:module'
import pino from 'pino'
import { env } from './env.js'

const require = createRequire(import.meta.url)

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

function prettyTransport(): pino.TransportSingleOptions | undefined {
  // Never load pino-pretty on Render/production — it is a devDependency.
  if (env.NODE_ENV !== 'development' || env.isTest) return undefined
  try {
    require.resolve('pino-pretty')
  } catch {
    return undefined
  }
  return {
    target: 'pino-pretty',
    options: { colorize: true, translateTime: 'SYS:standard' },
  }
}

export const logger = pino({
  level: env.LOG_LEVEL,
  name: env.APP_NAME,
  redact: {
    paths: redactPaths,
    censor: '[Redacted]',
  },
  transport: prettyTransport(),
})

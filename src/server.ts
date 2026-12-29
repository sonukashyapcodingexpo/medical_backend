import { createApp } from './app.js'
import { connectDb, disconnectDb } from './config/db.js'
import { env } from './config/env.js'
import { logger } from './config/logger.js'
import { initSentry } from './config/sentry.js'
import { startBackgroundScheduler } from './modules/jobs/scheduledJobs.service.js'

async function main() {
  initSentry()
  await connectDb()
  const app = createApp()

  const server = app.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        prefix: env.API_PREFIX,
        docs: `${env.APP_URL}${env.API_PREFIX}/docs`,
        phase: 6,
      },
      'HealthHome Cares API listening',
    )
  })

  const stopScheduler =
    env.isTest || process.env.ENABLE_SCHEDULER === 'false'
      ? () => undefined
      : startBackgroundScheduler()

  let shuttingDown = false

  const shutdown = async (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    stopScheduler()
    logger.info({ signal }, 'Shutting down')

    server.close(async (closeError) => {
      if (closeError) {
        logger.error({ err: closeError }, 'Error while closing HTTP server')
      }
      try {
        await disconnectDb()
        process.exit(0)
      } catch (error) {
        logger.error({ err: error }, 'Error while disconnecting MongoDB')
        process.exit(1)
      }
    })

    setTimeout(() => {
      logger.error('Forced shutdown after timeout')
      process.exit(1)
    }, 10_000).unref()
  }

  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

main().catch((error) => {
  logger.fatal({ err: error }, 'Failed to start server')
  process.exit(1)
})

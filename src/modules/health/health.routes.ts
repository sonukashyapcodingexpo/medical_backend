import { Router } from 'express'
import { isDbReady } from '../../config/db.js'
import { env } from '../../config/env.js'
import { successResponse } from '../../utils/ApiResponse.js'

export const healthRouter = Router()

healthRouter.get('/health', (_req, res) => {
  res.status(200).json(
    successResponse({
      status: 'ok',
      service: env.APP_NAME,
      env: env.NODE_ENV,
      timestamp: new Date().toISOString(),
    }),
  )
})

healthRouter.get('/ready', (_req, res) => {
  const ready = isDbReady()
  if (!ready) {
    res.status(503).json({
      success: false,
      message: 'Database not ready',
      code: 'NOT_READY',
      data: { mongo: false },
    })
    return
  }

  res.status(200).json(
    successResponse({
      status: 'ready',
      mongo: true,
      timestamp: new Date().toISOString(),
    }),
  )
})

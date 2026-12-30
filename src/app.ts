import compression from 'compression'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import swaggerUi from 'swagger-ui-express'
import { env } from './config/env.js'
import { logger } from './config/logger.js'
import { openApiDocument } from './docs/openapi.js'
import { optionalAuth } from './middlewares/auth.js'
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js'
import { requestId } from './middlewares/requestId.js'
import { catalogAdminRouter } from './modules/admin/catalogAdmin.routes.js'
import { adminRouter } from './modules/admin/admin.routes.js'
import {
  adminApplicationsRouter,
  applicationsRouter,
} from './modules/applications/application.routes.js'
import { professionalAssignmentRouter } from './modules/assignment/assignment.routes.js'
import { authRouter } from './modules/auth/auth.routes.js'
import { bookingsRouter } from './modules/bookings/booking.routes.js'
import { cartRouter, equipmentOrdersRouter } from './modules/cart/cart.routes.js'
import { catalogRouter } from './modules/catalog/catalog.routes.js'
import { diagnosticsRouter } from './modules/diagnostics/diagnostic.routes.js'
import { invoiceRoutes } from './modules/finance/invoice.routes.js'
import { healthRouter } from './modules/health/health.routes.js'
import { systemRouter } from './modules/system/system.routes.js'
import { medicalRecordsRouter } from './modules/medical-records/medicalRecord.routes.js'
import { notificationsRouter } from './modules/notifications/notification.routes.js'
import { paymentsRouter } from './modules/payments/payment.routes.js'
import { prescriptionsRouter } from './modules/prescriptions/prescription.routes.js'
import { adminReviewsRouter } from './modules/reviews/review.routes.js'
import { usersRouter } from './modules/users/users.routes.js'
import {
  adminProfessionalsRouter,
  professionalPortalRouter,
} from './modules/professionals/portal.routes.js'
import { callsRouter } from './modules/calls/call.routes.js'
import { messagesRouter } from './modules/messages/message.routes.js'
import { paymentMethodsRouter } from './modules/payment-methods/paymentMethod.routes.js'
import { resolveStorageProvider } from './modules/storage/objectStorage.js'
import { storageRouter } from './modules/storage/storage.routes.js'
import { supportRouter } from './modules/support/support.routes.js'
import { videoRouter } from './modules/video/video.routes.js'
import { successResponse } from './utils/ApiResponse.js'

export function createApp() {
  const app = express()

  app.disable('x-powered-by')
  app.set('trust proxy', 1)
  app.use(requestId)
  app.use(helmet())
  app.use(compression())
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.corsOrigins.includes(origin)) {
          callback(null, true)
          return
        }
        callback(new Error(`Origin not allowed by CORS: ${origin}`))
      },
      credentials: true,
    }),
  )
  app.use(express.json({ limit: '1mb' }))
  app.use(express.urlencoded({ extended: true }))
  app.use(cookieParser())

  const limitOptions = {
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests', code: 'RATE_LIMITED' },
  }
  const generalLimit = rateLimit({
    ...limitOptions,
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.RATE_LIMIT_MAX,
    skip: (req) => req.path === '/health' || req.path === '/ready',
  })
  // Several patients and staff can share a network. Authenticated live updates
  // use a per-account budget. Invalid tokens retain the IP limit.
  const liveUpdateLimit = rateLimit({
    ...limitOptions,
    windowMs: 60_000,
    max: 60,
    keyGenerator: (req) => req.user!.id,
  })
  app.use(`${env.API_PREFIX}/bookings/:id/location`, optionalAuth)
  app.get(`${env.API_PREFIX}/calls/sessions/:id`, optionalAuth)
  app.use((req, res, next) => (req.user ? liveUpdateLimit : generalLimit)(req, res, next))

  app.use((req, _res, next) => {
    logger.debug({ requestId: req.requestId, method: req.method, path: req.path }, 'request')
    next()
  })

  app.use(healthRouter)
  app.use(`${env.API_PREFIX}/system`, systemRouter)
  app.use(`${env.API_PREFIX}/auth`, authRouter)
  app.use(`${env.API_PREFIX}/users`, usersRouter)
  app.use(`${env.API_PREFIX}/catalog`, catalogRouter)
  app.use(`${env.API_PREFIX}/bookings`, bookingsRouter)
  app.use(`${env.API_PREFIX}/payments`, paymentsRouter)
  app.use(`${env.API_PREFIX}/invoices`, invoiceRoutes(false))
  app.use(`${env.API_PREFIX}/professional/invoices`, invoiceRoutes(true))
  app.use(`${env.API_PREFIX}/payment-methods`, paymentMethodsRouter)
  app.use(`${env.API_PREFIX}/messages`, messagesRouter)
  app.use(`${env.API_PREFIX}/support`, supportRouter)
  app.use(`${env.API_PREFIX}/cart`, cartRouter)
  app.use(`${env.API_PREFIX}/equipment/orders`, equipmentOrdersRouter)
  app.use(`${env.API_PREFIX}/professional/assignments`, professionalAssignmentRouter)
  app.use(`${env.API_PREFIX}/medical-records`, medicalRecordsRouter)
  app.use(`${env.API_PREFIX}/prescriptions`, prescriptionsRouter)
  app.use(`${env.API_PREFIX}/diagnostics`, diagnosticsRouter)
  app.use(`${env.API_PREFIX}/calls`, callsRouter)
  app.use(`${env.API_PREFIX}/video`, videoRouter)
  app.use(`${env.API_PREFIX}/storage`, storageRouter)
  app.use(`${env.API_PREFIX}/notifications`, notificationsRouter)
  app.use(`${env.API_PREFIX}/applications`, applicationsRouter)
  app.use(`${env.API_PREFIX}/professional`, professionalPortalRouter)
  app.use(`${env.API_PREFIX}/admin/applications`, adminApplicationsRouter)
  app.use(`${env.API_PREFIX}/admin/professionals`, adminProfessionalsRouter)
  app.use(`${env.API_PREFIX}/admin/catalog`, catalogAdminRouter)
  app.use(`${env.API_PREFIX}/admin/reviews`, adminReviewsRouter)
  app.use(`${env.API_PREFIX}/admin`, adminRouter)

  app.get(`${env.API_PREFIX}/docs.json`, (_req, res) => {
    res.status(200).json(openApiDocument)
  })

  app.use(
    `${env.API_PREFIX}/docs`,
    swaggerUi.serve,
    swaggerUi.setup(openApiDocument, {
      customSiteTitle: `${env.APP_NAME} API Docs`,
    }),
  )

  app.get(env.API_PREFIX, (_req, res) => {
    res.status(200).json(
      successResponse({
        name: env.APP_NAME,
        phase: 'production-A-F',
        features: {
          calls: true,
          liveLocation: true,
          payments: env.PAYMENT_PROVIDER,
          agoraConfigured: Boolean(env.AGORA_APP_ID && env.AGORA_APP_CERTIFICATE),
          storageProvider: resolveStorageProvider(),
        },
        docs: `${env.API_PREFIX}/docs`,
        clientLoginEnabled: env.CLIENT_LOGIN_ENABLED,
      }),
    )
  })

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}

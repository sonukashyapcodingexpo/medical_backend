import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { env } from '../../config/env.js'
import { authenticate } from '../../middlewares/auth.js'
import { validate } from '../../utils/validate.js'
import * as authController from './auth.controller.js'
import {
  forgotBodySchema,
  loginBodySchema,
  refreshBodySchema,
  registerBodySchema,
  resetBodySchema,
  updateMeBodySchema,
} from './auth.schemas.js'

const authLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.AUTH_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many auth attempts, try again later',
    code: 'RATE_LIMITED',
  },
})

export const authRouter = Router()

authRouter.post(
  '/register',
  authLimiter,
  validate(registerBodySchema),
  authController.register,
)
authRouter.post('/login', authLimiter, validate(loginBodySchema), authController.login)
authRouter.post('/refresh', authLimiter, validate(refreshBodySchema), authController.refresh)
authRouter.post('/logout', authController.logout)
authRouter.post('/logout-all', authenticate, authController.logoutAll)
authRouter.get('/me', authenticate, authController.me)
authRouter.patch(
  '/me',
  authenticate,
  validate(updateMeBodySchema),
  authController.updateProfile,
)
authRouter.post('/forgot', authLimiter, validate(forgotBodySchema), authController.forgot)
authRouter.post('/reset', authLimiter, validate(resetBodySchema), authController.reset)

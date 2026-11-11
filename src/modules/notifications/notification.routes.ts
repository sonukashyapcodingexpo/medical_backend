import { Router } from 'express'
import { z } from 'zod'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as notificationService from './notification.service.js'

export const notificationsRouter = Router()

notificationsRouter.use(authenticate)

notificationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const items = await notificationService.listNotifications(req.user!.id)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

notificationsRouter.post(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const item = await notificationService.markRead(req.user!.id, String(req.params.id))
    res.status(200).json(successResponse(item, 'Marked read'))
  }),
)

notificationsRouter.put(
  '/preferences',
  validate(
    z.object({
      channels: z
        .object({
          in_app: z.boolean().optional(),
          email: z.boolean().optional(),
          sms: z.boolean().optional(),
          push: z.boolean().optional(),
        })
        .optional(),
      mutedTemplateKeys: z.array(z.string()).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const prefs = await notificationService.upsertPreferences(req.user!.id, req.body)
    res.status(200).json(successResponse(prefs, 'Preferences saved'))
  }),
)

notificationsRouter.post(
  '/admin/drain',
  authorize('admin'),
  asyncHandler(async (_req, res) => {
    const result = await notificationService.drainNotificationQueue()
    res.status(200).json(successResponse(result, result.skipped ? 'Skipped' : 'Drain complete'))
  }),
)

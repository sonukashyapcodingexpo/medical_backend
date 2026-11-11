import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as service from './message.service.js'

export const messagesRouter = Router()
messagesRouter.use(authenticate)

messagesRouter.get(
  '/threads',
  asyncHandler(async (req, res) => {
    const items = await service.listThreads(req.user!.id)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

messagesRouter.post(
  '/threads',
  validate(
    z.object({
      peerUserId: z.string().min(1),
      subject: z.string().trim().max(200).optional(),
      bookingId: z.string().optional(),
      body: z.string().trim().max(4000).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const created = await service.createThread(req.user!.id, req.body)
    res.status(201).json(successResponse(created, 'Thread created'))
  }),
)

messagesRouter.get(
  '/threads/:id',
  asyncHandler(async (req, res) => {
    const thread = await service.getThread(req.user!.id, String(req.params.id))
    res.status(200).json(successResponse(thread, 'OK'))
  }),
)

messagesRouter.post(
  '/threads/:id/messages',
  validate(z.object({ body: z.string().trim().min(1).max(4000) })),
  asyncHandler(async (req, res) => {
    const msg = await service.postMessage(req.user!.id, String(req.params.id), req.body.body)
    res.status(201).json(successResponse(msg, 'Sent'))
  }),
)

messagesRouter.post(
  '/threads/:id/read',
  asyncHandler(async (req, res) => {
    const result = await service.markThreadRead(req.user!.id, String(req.params.id))
    res.status(200).json(successResponse(result, 'OK'))
  }),
)

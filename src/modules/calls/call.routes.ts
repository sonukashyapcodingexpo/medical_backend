import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import { CALL_TYPES } from './callSession.model.js'
import * as callService from './call.service.js'

export const callsRouter = Router()

callsRouter.use(authenticate)

callsRouter.post(
  '/sessions',
  validate(
    z.object({
      bookingId: z.string().min(1),
      callType: z.enum(CALL_TYPES).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const session = await callService.createCallSession({
      userId: req.user!.id,
      role: req.user!.role,
      bookingId: req.body.bookingId,
      callType: req.body.callType,
    })
    res.status(201).json(successResponse(session, 'Call session created'))
  }),
)

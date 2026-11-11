import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as callService from '../calls/call.service.js'

/** @deprecated Prefer POST /calls/sessions — kept for older clients. */
export const videoRouter = Router()

videoRouter.use(authenticate)

videoRouter.post(
  '/sessions',
  validate(z.object({ bookingId: z.string().min(1) })),
  asyncHandler(async (req, res) => {
    const session = await callService.createLegacyVideoSession(
      req.user!.id,
      req.user!.role,
      req.body.bookingId,
    )
    res.status(201).json(successResponse(session, 'Video join token issued'))
  }),
)

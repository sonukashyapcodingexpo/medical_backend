import { Router } from 'express'
import { z } from 'zod'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as reviewService from './review.service.js'

export const adminReviewsRouter = Router()

adminReviewsRouter.use(authenticate, authorize('admin'))

adminReviewsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined
    const items = await reviewService.listAdminReviews(status)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

adminReviewsRouter.post(
  '/:id/moderate',
  validate(z.object({ moderationStatus: z.enum(['published', 'hidden', 'rejected']) })),
  asyncHandler(async (req, res) => {
    const review = await reviewService.moderateReview(
      req.user!.id,
      String(req.params.id),
      req.body.moderationStatus,
      { requestId: req.requestId, ip: req.ip },
    )
    res.status(200).json(successResponse(review, 'Review moderated'))
  }),
)

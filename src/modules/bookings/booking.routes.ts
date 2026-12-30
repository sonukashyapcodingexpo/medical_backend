import { Router } from 'express'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { ApiError } from '../../utils/ApiError.js'
import { validate } from '../../utils/validate.js'
import {
  hashRequestBody,
  loadIdempotentResponse,
  replayIdempotent,
  saveIdempotentResponse,
} from '../common/idempotency.service.js'
import { z } from 'zod'
import * as assignmentService from '../assignment/assignment.service.js'
import * as reviewService from '../reviews/review.service.js'
import * as bookingService from './booking.service.js'
import * as locationService from './location.service.js'
import {
  bookingIdParamsSchema,
  cancelBookingBodySchema,
  createBookingBodySchema,
  listBookingsQuerySchema,
} from './booking.schemas.js'

export const bookingsRouter = Router()

bookingsRouter.use(authenticate)

bookingsRouter.post(
  '/',
  validate(createBookingBodySchema),
  asyncHandler(async (req, res) => {
    const idempotencyKey = req.header('idempotency-key')?.trim()
    if (!idempotencyKey) {
      throw new ApiError(400, 'Idempotency-Key header is required', {
        code: 'IDEMPOTENCY_REQUIRED',
      })
    }

    const route = 'POST /bookings'
    const requestHash = hashRequestBody(req.body)
    const existing = await loadIdempotentResponse({
      key: idempotencyKey,
      accountUserId: req.user!.id,
      route,
      requestHash,
    })
    if (existing) {
      replayIdempotent(res, existing.statusCode, existing.responseBody)
      return
    }

    const booking = await bookingService.createBookingHold(req.user!.id, req.body)
    const body = successResponse(booking, 'Reservation created')
    await saveIdempotentResponse({
      key: idempotencyKey,
      accountUserId: req.user!.id,
      route,
      requestHash,
      statusCode: 201,
      responseBody: body,
    })
    res.status(201).json(body)
  }),
)

bookingsRouter.get(
  '/',
  validate(listBookingsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await bookingService.listBookings(
      req.user!.id,
      req.query as unknown as {
        status?: never
        tab?: 'Upcoming' | 'Completed' | 'Cancelled'
        page: number
        limit: number
      },
    )
    res.status(200).json(successResponse(result.items, 'OK', result.meta))
  }),
)

bookingsRouter.get(
  '/:id',
  validate(bookingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const booking = await bookingService.getBookingDetail(req.user!.id, String(req.params.id))
    res.status(200).json(successResponse(booking, 'OK'))
  }),
)

bookingsRouter.get(
  '/:id/track',
  validate(bookingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const track = await bookingService.trackBooking(req.user!.id, String(req.params.id))
    res.status(200).json(successResponse(track, 'OK'))
  }),
)

bookingsRouter.get(
  '/:id/assignment',
  validate(bookingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const assignment = await assignmentService.getBookingAssignment(
      req.user!.id,
      String(req.params.id),
      req.user!.role === 'admin',
    )
    res.status(200).json(successResponse(assignment, 'OK'))
  }),
)

bookingsRouter.post(
  '/:id/cancel',
  validate(bookingIdParamsSchema, 'params'),
  validate(cancelBookingBodySchema),
  asyncHandler(async (req, res) => {
    const booking = await bookingService.cancelBooking(
      req.user!.id,
      String(req.params.id),
      (req.body as { reason?: string }).reason,
    )
    res.status(200).json(successResponse(booking, 'Booking cancelled'))
  }),
)

bookingsRouter.post(
  '/:id/reschedule',
  validate(bookingIdParamsSchema, 'params'),
  validate(
    z.object({
      scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      scheduledSlotStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      scheduledSlotEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      reason: z.string().trim().max(500).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const updated = await bookingService.rescheduleBooking({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      bookingId: String(req.params.id),
      ...req.body,
    })
    res.status(200).json(successResponse(updated, 'Booking rescheduled'))
  }),
)

bookingsRouter.post(
  '/:id/review',
  validate(bookingIdParamsSchema, 'params'),
  validate(
    z.object({
      rating: z.number().int().min(1).max(5),
      comment: z.string().max(2000).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const review = await reviewService.createReview(req.user!.id, String(req.params.id), req.body)
    res.status(201).json(successResponse(review, 'Review submitted'))
  }),
)

const locationParams = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) })
bookingsRouter.use('/:id/location', validate(locationParams, 'params'), (_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store')
  next()
})

bookingsRouter.post(
  '/:id/location',
  validate(
    z.object({
      assignmentId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
      lat: z.number(),
      lng: z.number(),
      accuracyMeters: z.number().positive().optional(),
      recordedAt: z.string().datetime().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const point = await locationService.postBookingLocation({
      userId: req.user!.id,
      bookingId: String(req.params.id),
      ...req.body,
    })
    res.status(201).json(successResponse(point, 'Location recorded'))
  }),
)

bookingsRouter.get(
  '/:id/location',
  asyncHandler(async (req, res) => {
    const point = await locationService.getLatestBookingLocation({
      userId: req.user!.id,
      role: req.user!.role,
      bookingId: String(req.params.id),
    })
    res.status(200).json(successResponse(point, 'OK'))
  }),
)

bookingsRouter.get(
  '/:id/location/history',
  asyncHandler(async (req, res) => {
    const points = await locationService.getBookingLocationHistory({
      userId: req.user!.id,
      role: req.user!.role,
      bookingId: String(req.params.id),
    })
    res.status(200).json(successResponse(points, 'OK'))
  }),
)

bookingsRouter.get(
  '/:id/location/live',
  asyncHandler(async (req, res) => {
    const query = z.object({
      after: z.string().datetime().optional(),
      assignmentId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
      checkOnly: z.literal('true').optional(),
    }).parse(req.query)
    const state = await locationService.getLiveTracking({
      userId: req.user!.id,
      role: req.user!.role,
      bookingId: String(req.params.id),
      ...query,
    })
    res.status(200).json(successResponse(state, 'OK'))
  }),
)

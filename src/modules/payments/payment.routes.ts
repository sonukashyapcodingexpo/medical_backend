import { Router } from 'express'
import { z } from 'zod'
import { env } from '../../config/env.js'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { ApiError } from '../../utils/ApiError.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as paymentService from './payment.service.js'
import {
  verifyPhonePeChecksum,
  verifyRazorpayWebhookSignature,
} from './providers/paymentProvider.js'

const intentSchema = z.object({
  targetType: z.enum(['booking', 'equipment_order']),
  targetId: z.string().min(1),
  provider: z.enum(['mock', 'phonepe', 'razorpay', 'stripe']).optional(),
})

const confirmSchema = z.object({
  paymentId: z.string().min(1),
  outcome: z.enum(['success', 'failed']).optional(),
})

const webhookSchema = z.object({
  providerEventId: z.string().min(1),
  paymentId: z.string().min(1),
  status: z.enum(['paid', 'failed']),
})

export const paymentsRouter = Router()

paymentsRouter.post(
  '/intent',
  authenticate,
  validate(intentSchema),
  asyncHandler(async (req, res) => {
    const payment = await paymentService.createPaymentIntent(req.user!.id, req.body)
    res.status(201).json(successResponse(payment, 'Payment intent created'))
  }),
)

paymentsRouter.post(
  '/confirm',
  authenticate,
  validate(confirmSchema),
  asyncHandler(async (req, res) => {
    const idempotencyKey = req.header('idempotency-key')?.trim()
    const result = await paymentService.confirmPayment(req.user!.id, {
      ...req.body,
      idempotencyKey,
    })
    res.status(200).json(successResponse(result, 'Payment confirmed'))
  }),
)

paymentsRouter.post(
  '/webhooks/phonepe',
  validate(z.object({ response: z.string().min(1) })),
  asyncHandler(async (req, res) => {
    const checksum = req.header('x-verify') ?? ''
    const base64Response = (req.body as { response: string }).response
    if (!verifyPhonePeChecksum(base64Response, '', checksum)) {
      throw new ApiError(401, 'Invalid PhonePe webhook checksum', { code: 'WEBHOOK_INVALID' })
    }
    let decoded: {
      data?: { merchantTransactionId?: string; transactionId?: string }
      code?: string
    } = {}
    try {
      decoded = JSON.parse(Buffer.from(base64Response, 'base64').toString('utf8'))
    } catch {
      throw new ApiError(400, 'Malformed PhonePe webhook payload', { code: 'WEBHOOK_INVALID' })
    }
    const merchantTransactionId = decoded?.data?.merchantTransactionId
    if (!merchantTransactionId) {
      throw new ApiError(400, 'Missing merchantTransactionId', { code: 'WEBHOOK_INVALID' })
    }
    const eventId = `phonepe:${merchantTransactionId}:${decoded?.data?.transactionId ?? decoded?.code ?? 'evt'}`
    const result = await paymentService.verifyPhonePePayment({
      merchantTransactionId,
      providerEventId: eventId,
    })
    res.status(200).json(successResponse(result, 'PhonePe webhook processed'))
  }),
)

paymentsRouter.post(
  '/:id/verify',
  authenticate,
  asyncHandler(async (req, res) => {
    const result = await paymentService.verifyPhonePePayment({
      paymentId: String(req.params.id),
      accountUserId: req.user!.id,
      isAdmin: req.user!.role === 'admin',
    })
    res.status(200).json(successResponse(result, 'Payment status checked'))
  }),
)

paymentsRouter.post(
  '/webhook',
  validate(webhookSchema),
  asyncHandler(async (req, res) => {
    if (env.PAYMENT_PROVIDER === 'phonepe') {
      throw new ApiError(400, 'Use /payments/webhooks/phonepe for PhonePe callbacks', {
        code: 'WEBHOOK_ROUTE_MISMATCH',
      })
    }
    if (env.PAYMENT_PROVIDER === 'razorpay') {
      const signature = req.header('x-razorpay-signature') ?? ''
      const raw = JSON.stringify(req.body)
      if (env.RAZORPAY_WEBHOOK_SECRET && !verifyRazorpayWebhookSignature(raw, signature)) {
        throw new ApiError(401, 'Invalid Razorpay signature', { code: 'WEBHOOK_INVALID' })
      }
    }

    const result = await paymentService.handleMockWebhook(req.body)
    res
      .status(200)
      .json(successResponse(result, result.duplicate ? 'Duplicate event' : 'Webhook processed'))
  }),
)

paymentsRouter.get(
  '/:id',
  authenticate,
  asyncHandler(async (req, res) => {
    const payment = await paymentService.getPayment(
      req.user!.id,
      String(req.params.id),
      req.user!.role === 'admin',
    )
    res.status(200).json(successResponse(payment, 'OK'))
  }),
)

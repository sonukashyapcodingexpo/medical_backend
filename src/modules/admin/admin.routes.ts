import { Router } from 'express'
import { z } from 'zod'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as assignmentService from '../assignment/assignment.service.js'
import {
  runExpireReservationsJob,
  runFlagExpiredCredentialsJob,
  runSendRemindersJob,
} from '../jobs/scheduledJobs.service.js'
import * as refundService from '../payments/refund.service.js'
import * as financeService from '../finance/finance.service.js'
import * as ops from './adminOps.service.js'

const assignSchema = z.object({
  professionalId: z.string().min(1),
})

export const adminRouter = Router()

adminRouter.use(authenticate, authorize('admin'))

adminRouter.get(
  '/metrics',
  asyncHandler(async (_req, res) => {
    res.status(200).json(successResponse(await ops.getMetrics(), 'OK'))
  }),
)

adminRouter.get(
  '/users',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined
    const page = req.query.page ? Number(req.query.page) : 1
    const limit = req.query.limit ? Number(req.query.limit) : 50
    res
      .status(200)
      .json(successResponse(await ops.listUsers(q, page, limit), 'OK'))
  }),
)

adminRouter.get(
  '/patients',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined
    const page = req.query.page ? Number(req.query.page) : 1
    const limit = req.query.limit ? Number(req.query.limit) : 50
    res
      .status(200)
      .json(successResponse(await ops.listPatients(q, page, limit), 'OK'))
  }),
)

adminRouter.get(
  '/patients/:id',
  asyncHandler(async (req, res) => {
    res
      .status(200)
      .json(successResponse(await ops.getPatient(String(req.params.id)), 'OK'))
  }),
)

adminRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    res.status(200).json(successResponse(await ops.getSettings(), 'OK'))
  }),
)

adminRouter.put(
  '/settings',
  validate(
    z.object({
      supportEmail: z.string().email().optional(),
      emergencyPhone: z.string().max(40).optional(),
      visitLengthMinutes: z.number().int().min(5).max(180).optional(),
      areas: z.array(z.string()).optional(),
      bookingHoursNote: z.string().max(500).optional(),
      platformCommissionPercent: z.number().min(0).max(100).optional(),
      credentialExpiryWarningDays: z.number().int().min(1).max(180).optional(),
      cancelFullRefundHours: z.number().min(0).max(720).optional(),
      cancelPartialRefundHours: z.number().min(0).max(720).optional(),
      cancelPartialRefundPercent: z.number().min(0).max(100).optional(),
      rescheduleCutoffHours: z.number().min(0).max(720).optional(),
      maxReschedulesPerBooking: z.number().int().min(0).max(20).optional(),
      supplierLegalName: z.string().trim().max(160).optional(),
      supplierGstin: z.string().trim().max(20).optional(),
      supplierAddress: z.string().trim().max(400).optional(),
      supplierState: z.string().trim().max(80).optional(),
      supplierStateCode: z.string().trim().max(4).optional(),
      defaultGstPercent: z.number().min(0).max(28).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    res
      .status(200)
      .json(successResponse(await ops.putSettings(req.body), 'Settings saved'))
  }),
)

adminRouter.get(
  '/bookings',
  asyncHandler(async (req, res) => {
    const result = await ops.listBookings({
      status:
        typeof req.query.status === 'string' ? req.query.status : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    })
    res.status(200).json(successResponse(result, 'OK'))
  }),
)

adminRouter.get(
  '/bookings/:id',
  asyncHandler(async (req, res) => {
    res
      .status(200)
      .json(successResponse(await ops.getBooking(String(req.params.id)), 'OK'))
  }),
)

adminRouter.post(
  '/bookings/:id/cancel',
  validate(z.object({ reason: z.string().max(500).optional() })),
  asyncHandler(async (req, res) => {
    const row = await ops.cancelBooking(
      String(req.params.id),
      req.user!.id,
      req.body.reason,
    )
    res.status(200).json(successResponse(row, 'Booking cancelled'))
  }),
)

adminRouter.post(
  '/bookings/:id/status',
  validate(z.object({ status: z.enum(['Upcoming', 'Active', 'Completed']) })),
  asyncHandler(async (req, res) => {
    const row = await ops.setBookingStatus(
      String(req.params.id),
      req.body.status,
      req.user!.id,
    )
    res.status(200).json(successResponse(row, 'Status updated'))
  }),
)

adminRouter.post(
  '/bookings/:id/assign',
  validate(assignSchema),
  asyncHandler(async (req, res) => {
    const result = await assignmentService.assignProfessional({
      bookingId: String(req.params.id),
      professionalId: req.body.professionalId,
      adminUserId: req.user!.id,
    })
    res.status(200).json(successResponse(result, 'Professional assigned'))
  }),
)

adminRouter.post(
  '/bookings/:id/reassign',
  validate(assignSchema),
  asyncHandler(async (req, res) => {
    const result = await assignmentService.assignProfessional({
      bookingId: String(req.params.id),
      professionalId: req.body.professionalId,
      adminUserId: req.user!.id,
      reassign: true,
    })
    res.status(200).json(successResponse(result, 'Professional reassigned'))
  }),
)

adminRouter.get(
  '/equipment/orders',
  asyncHandler(async (req, res) => {
    const page = req.query.page ? Number(req.query.page) : 1
    const limit = req.query.limit ? Number(req.query.limit) : 50
    const status =
      typeof req.query.status === 'string' && req.query.status.trim()
        ? req.query.status.trim()
        : undefined
    res
      .status(200)
      .json(
        successResponse(
          await ops.listEquipmentOrders({ page, limit, status }),
          'OK',
        ),
      )
  }),
)

adminRouter.get(
  '/equipment/orders/:id',
  asyncHandler(async (req, res) => {
    res
      .status(200)
      .json(
        successResponse(
          await ops.getEquipmentOrder(String(req.params.id)),
          'OK',
        ),
      )
  }),
)

adminRouter.post(
  '/equipment/orders/:id/status',
  validate(
    z.object({
      status: z.enum([
        'scheduled',
        'packed',
        'out_for_delivery',
        'delivered',
        'cancelled',
      ]),
    }),
  ),
  asyncHandler(async (req, res) => {
    const row = await ops.setEquipmentOrderStatus(
      String(req.params.id),
      req.body.status,
      req.user!.id,
    )
    res.status(200).json(successResponse(row, 'Order status updated'))
  }),
)

adminRouter.get(
  '/finance/overview',
  asyncHandler(async (_req, res) => {
    res.status(200).json(successResponse(await ops.financeOverview(), 'OK'))
  }),
)

adminRouter.get(
  '/finance/transactions',
  asyncHandler(async (_req, res) => {
    res.status(200).json(successResponse(await ops.listTransactions(), 'OK'))
  }),
)

adminRouter.get(
  '/finance/invoices',
  asyncHandler(async (req, res) => {
    const page = req.query.page ? Number(req.query.page) : 1
    const limit = req.query.limit ? Number(req.query.limit) : 50
    res
      .status(200)
      .json(
        successResponse(
          await financeService.listInvoices({ page, limit }),
          'OK',
        ),
      )
  }),
)

adminRouter.get(
  '/finance/invoices/:id',
  asyncHandler(async (req, res) => {
    res
      .status(200)
      .json(
        successResponse(
          await financeService.getInvoiceDetail(String(req.params.id)),
          'OK',
        ),
      )
  }),
)

adminRouter.get(
  '/finance/payouts',
  asyncHandler(async (req, res) => {
    const page = req.query.page ? Number(req.query.page) : 1
    const limit = req.query.limit ? Number(req.query.limit) : 50
    const status =
      typeof req.query.status === 'string' && req.query.status.trim()
        ? req.query.status.trim()
        : undefined
    const professionalId =
      typeof req.query.professionalId === 'string' &&
      req.query.professionalId.trim()
        ? req.query.professionalId.trim()
        : undefined
    res.status(200).json(
      successResponse(
        await financeService.listPayouts({
          page,
          limit,
          status,
          professionalId,
        }),
        'OK',
      ),
    )
  }),
)

adminRouter.post(
  '/finance/payouts/:id/settle',
  validate(
    z.object({
      reference: z.string().trim().max(120).optional(),
      note: z.string().trim().max(500).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const settled = await financeService.settlePayout(
      String(req.params.id),
      req.user!.id,
      req.body,
    )
    res.status(200).json(successResponse(settled, 'Payout settled'))
  }),
)

adminRouter.get(
  '/discounts',
  asyncHandler(async (_req, res) => {
    res.status(200).json(successResponse(await ops.listDiscounts(), 'OK'))
  }),
)

adminRouter.post(
  '/discounts',
  validate(
    z.object({
      code: z.string().trim().min(2).max(40),
      label: z.string().trim().min(2).max(120),
      type: z.enum(['percent', 'flat_paise']),
      value: z.number().positive(),
      active: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    res
      .status(201)
      .json(
        successResponse(await ops.createDiscount(req.body), 'Discount created'),
      )
  }),
)

adminRouter.patch(
  '/discounts/:id',
  validate(
    z.object({
      label: z.string().trim().min(2).max(120).optional(),
      value: z.number().positive().optional(),
      active: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    res
      .status(200)
      .json(
        successResponse(
          await ops.patchDiscount(String(req.params.id), req.body),
          'Updated',
        ),
      )
  }),
)

adminRouter.delete(
  '/discounts/:id',
  asyncHandler(async (req, res) => {
    res
      .status(200)
      .json(
        successResponse(
          await ops.deleteDiscount(String(req.params.id)),
          'Deleted',
        ),
      )
  }),
)

adminRouter.get(
  '/audit',
  asyncHandler(async (req, res) => {
    const page = req.query.page ? Number(req.query.page) : 1
    const limit = req.query.limit ? Number(req.query.limit) : 50
    res
      .status(200)
      .json(successResponse(await ops.listAudit({ page, limit }), 'OK'))
  }),
)

adminRouter.get(
  '/access',
  asyncHandler(async (_req, res) => {
    res.status(200).json(successResponse(ops.accessMatrix(), 'OK'))
  }),
)

adminRouter.post(
  '/jobs/expire-reservations',
  asyncHandler(async (_req, res) => {
    const locked = await runExpireReservationsJob()
    res
      .status(200)
      .json(
        successResponse(
          locked,
          locked.skipped ? 'Skipped' : 'Expired reservations',
        ),
      )
  }),
)

adminRouter.post(
  '/jobs/send-reminders',
  asyncHandler(async (_req, res) => {
    const locked = await runSendRemindersJob()
    res
      .status(200)
      .json(
        successResponse(
          locked,
          locked.skipped ? 'Skipped' : 'Reminders enqueued',
        ),
      )
  }),
)

adminRouter.post(
  '/jobs/flag-expired-credentials',
  asyncHandler(async (_req, res) => {
    const locked = await runFlagExpiredCredentialsJob()
    res
      .status(200)
      .json(
        successResponse(
          locked,
          locked.skipped ? 'Skipped' : 'Credential scan done',
        ),
      )
  }),
)

adminRouter.post(
  '/refunds',
  validate(
    z.object({
      paymentId: z.string().min(1),
      amountPaise: z.number().int().positive(),
      reason: z.string().min(1).max(500),
    }),
  ),
  asyncHandler(async (req, res) => {
    const refund = await refundService.createRefund(
      req.user!.id,
      {
        ...req.body,
        idempotencyKey: req.header('idempotency-key')?.trim(),
      },
      { requestId: req.requestId, ip: req.ip },
    )
    res.status(201).json(successResponse(refund, 'Refund authorized'))
  }),
)

adminRouter.get(
  '/refunds',
  asyncHandler(async (req, res) => {
    const paymentId =
      typeof req.query.paymentId === 'string' ? req.query.paymentId : undefined
    const items = await refundService.listRefunds(paymentId)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

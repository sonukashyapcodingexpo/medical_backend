import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as diagnosticService from './diagnostic.service.js'

const createSchema = z.object({
  patientProfileId: z.string().min(1),
  testName: z.string().min(1),
  labPartner: z.string().optional(),
  bookingId: z.string().optional(),
  scheduledDate: z.string().optional(),
  scheduledSlot: z.string().optional(),
})

const reportSchema = z.object({
  reportStorageKey: z.string().min(1),
})

export const diagnosticsRouter = Router()

diagnosticsRouter.use(authenticate)

diagnosticsRouter.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const patientProfileId =
      typeof req.query.patientProfileId === 'string' ? req.query.patientProfileId : undefined
    const items = await diagnosticService.listDiagnosticOrders(req.user!.id, patientProfileId)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

diagnosticsRouter.post(
  '/orders',
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const created = await diagnosticService.createDiagnosticOrder(req.user!.id, req.body)
    res.status(201).json(successResponse(created, 'Diagnostic order created'))
  }),
)

diagnosticsRouter.post(
  '/orders/:id/reports',
  validate(reportSchema),
  asyncHandler(async (req, res) => {
    const updated = await diagnosticService.attachReport(
      req.user!.id,
      String(req.params.id),
      req.body,
    )
    res.status(200).json(successResponse(updated, 'Report attached'))
  }),
)

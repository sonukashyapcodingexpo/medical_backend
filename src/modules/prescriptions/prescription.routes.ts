import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as prescriptionService from './prescription.service.js'

const createSchema = z.object({
  patientProfileId: z.string().min(1),
  professionalId: z.string().min(1),
  bookingId: z.string().optional(),
  documentId: z.string().optional(),
  medications: z
    .array(
      z.object({
        name: z.string().min(1),
        dosage: z.string().optional(),
        frequency: z.string().optional(),
        duration: z.string().optional(),
        instructions: z.string().optional(),
      }),
    )
    .min(1),
})

export const prescriptionsRouter = Router()

prescriptionsRouter.use(authenticate)

prescriptionsRouter.get(
  '/',
  validate(z.object({ patientProfileId: z.string().min(1) }), 'query'),
  asyncHandler(async (req, res) => {
    const items = await prescriptionService.listPrescriptions(
      req.user!.id,
      String((req.query as { patientProfileId: string }).patientProfileId),
    )
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

prescriptionsRouter.post(
  '/',
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const created = await prescriptionService.createPrescription(req.user!.id, req.body)
    res.status(201).json(successResponse(created, 'Prescription created'))
  }),
)

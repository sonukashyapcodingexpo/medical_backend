import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import { MEDICAL_RECORD_TYPES } from './medicalRecord.model.js'
import * as medicalRecordService from './medicalRecord.service.js'

const createSchema = z.object({
  patientProfileId: z.string().min(1),
  type: z.enum(MEDICAL_RECORD_TYPES),
  title: z.string().trim().min(1).max(200),
  body: z.string().max(10_000).optional(),
  structured: z.unknown().optional(),
  documentIds: z.array(z.string()).optional(),
})

const listQuerySchema = z.object({
  patientProfileId: z.string().min(1),
})

export const medicalRecordsRouter = Router()

medicalRecordsRouter.use(authenticate)

medicalRecordsRouter.get(
  '/',
  validate(listQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const items = await medicalRecordService.listMedicalRecords(
      req.user!.id,
      String((req.query as { patientProfileId: string }).patientProfileId),
    )
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

medicalRecordsRouter.post(
  '/',
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const created = await medicalRecordService.createMedicalRecord(
      req.user!.id,
      req.user!.role,
      req.body,
    )
    res.status(201).json(successResponse(created, 'Medical record created'))
  }),
)

medicalRecordsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const record = await medicalRecordService.getMedicalRecord(
      req.user!.id,
      req.user!.role,
      String(req.params.id),
      req.requestId,
    )
    res.status(200).json(successResponse(record, 'OK'))
  }),
)

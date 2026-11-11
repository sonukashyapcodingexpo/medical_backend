import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import { FAMILY_PERMISSIONS } from './familyAccess.model.js'
import * as familyAccessService from './familyAccess.service.js'
import * as usersService from './users.service.js'

const createPatientSchema = z.object({
  name: z.string().trim().min(2).max(120),
  relation: z.string().trim().max(60).optional(),
  age: z.number().int().positive().max(120).optional(),
  gender: z.string().trim().max(40).optional(),
  notes: z.string().trim().max(500).optional(),
  isDefault: z.boolean().optional(),
})

const createAddressSchema = z.object({
  label: z.enum(['Home', 'Work', 'Other']).optional(),
  recipientName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(20).optional(),
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().max(80).optional(),
  pincode: z.string().trim().min(4).max(12),
  area: z.string().trim().max(80).optional(),
  isDefault: z.boolean().optional(),
})

export const usersRouter = Router()

usersRouter.use(authenticate)

usersRouter.get(
  '/me/patients',
  asyncHandler(async (req, res) => {
    const items = await usersService.listPatients(req.user!.id)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

usersRouter.post(
  '/me/patients',
  validate(createPatientSchema),
  asyncHandler(async (req, res) => {
    const created = await usersService.createPatient(req.user!.id, req.body)
    res.status(201).json(successResponse(created, 'Patient profile created'))
  }),
)

usersRouter.get(
  '/me/addresses',
  asyncHandler(async (req, res) => {
    const items = await usersService.listAddresses(req.user!.id)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

usersRouter.post(
  '/me/addresses',
  validate(createAddressSchema),
  asyncHandler(async (req, res) => {
    const created = await usersService.createAddress(req.user!.id, req.body)
    res.status(201).json(successResponse(created, 'Address created'))
  }),
)

const accessBodySchema = z.object({
  permissions: z.array(z.enum(FAMILY_PERMISSIONS)).min(1),
  granteeUserId: z.string().optional(),
  consentVersion: z.string().optional(),
})

usersRouter.get(
  '/me/patients/:id/access',
  asyncHandler(async (req, res) => {
    const grants = await familyAccessService.listAccessForProfile(
      req.user!.id,
      String(req.params.id),
    )
    res.status(200).json(successResponse(grants, 'OK'))
  }),
)

usersRouter.put(
  '/me/patients/:id/access',
  validate(accessBodySchema),
  asyncHandler(async (req, res) => {
    const grant = await familyAccessService.upsertAccessForProfile(
      req.user!.id,
      String(req.params.id),
      req.body,
    )
    res.status(200).json(successResponse(grant, 'Access grant saved'))
  }),
)

usersRouter.post(
  '/me/patients/:id/access/revoke',
  asyncHandler(async (req, res) => {
    const result = await familyAccessService.revokeAccess(
      req.user!.id,
      String(req.params.id),
      typeof req.body?.grantId === 'string' ? req.body.grantId : undefined,
    )
    res.status(200).json(successResponse(result, 'Access revoked'))
  }),
)

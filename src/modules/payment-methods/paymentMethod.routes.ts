import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as service from './paymentMethod.service.js'

export const paymentMethodsRouter = Router()
paymentMethodsRouter.use(authenticate)

paymentMethodsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const items = await service.listMethods(req.user!.id)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

paymentMethodsRouter.post(
  '/',
  validate(
    z.object({
      type: z.enum(['upi', 'card']),
      label: z.string().trim().min(2).max(80),
      upiId: z.string().trim().min(3).max(120).optional(),
      last4: z.string().trim().length(4).optional(),
      brand: z.string().trim().max(40).optional(),
      isDefault: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const created = await service.createMethod(req.user!.id, req.body)
    res.status(201).json(successResponse(created, 'Payment method saved'))
  }),
)

paymentMethodsRouter.post(
  '/:id/default',
  asyncHandler(async (req, res) => {
    const row = await service.setDefault(req.user!.id, String(req.params.id))
    res.status(200).json(successResponse(row, 'Default updated'))
  }),
)

paymentMethodsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await service.deleteMethod(req.user!.id, String(req.params.id))
    res.status(200).json(successResponse(result, 'Deleted'))
  }),
)

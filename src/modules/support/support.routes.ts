import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as service from './support.service.js'

export const supportRouter = Router()
supportRouter.use(authenticate)

supportRouter.get(
  '/tickets',
  asyncHandler(async (req, res) => {
    const items = await service.listTickets(req.user!.id)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

supportRouter.post(
  '/tickets',
  validate(
    z.object({
      subject: z.string().trim().min(3).max(200),
      body: z.string().trim().min(5).max(4000),
    }),
  ),
  asyncHandler(async (req, res) => {
    const created = await service.createTicket(req.user!.id, req.body)
    res.status(201).json(successResponse(created, 'Ticket created'))
  }),
)

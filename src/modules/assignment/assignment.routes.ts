import { Router } from 'express'
import { z } from 'zod'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { ApiError } from '../../utils/ApiError.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import { ProfessionalAccount } from '../professionals/professionalAccount.model.js'
import { Professional } from '../catalog/professional.model.js'
import * as assignmentService from './assignment.service.js'

const rejectSchema = z.object({
  reason: z.string().trim().max(500).optional(),
})

async function resolveProfessionalId(req: {
  user?: { id: string; role?: string }
  query: Record<string, unknown>
  body?: Record<string, unknown>
}): Promise<string> {
  const fromQuery = String(req.query.professionalId ?? req.body?.professionalId ?? '')
  if (fromQuery && req.user?.role === 'admin') return fromQuery
  if (req.user?.role === 'professional' || req.user?.role === 'admin') {
    const account = await ProfessionalAccount.findOne({ accountUserId: req.user.id })
    const id = account?.publicProfessionalId
    if (account && account.operationalState !== 'active') throw new ApiError(403, 'Professional is inactive')
    if (id && (!fromQuery || fromQuery === id)) return id
    if (!account && fromQuery && await Professional.exists({
      _id: fromQuery, accountUserId: req.user.id, active: true,
    })) return fromQuery
    if (fromQuery) throw new ApiError(403, 'Not assigned to this professional profile')
  }
  throw new ApiError(400, 'professionalId required', { code: 'PROFESSIONAL_ID_REQUIRED' })
}

export const professionalAssignmentRouter = Router()

professionalAssignmentRouter.use(authenticate, authorize('professional', 'admin'))

professionalAssignmentRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const professionalId = await resolveProfessionalId(req)
    const items = await assignmentService.listProfessionalAssignments(professionalId)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

professionalAssignmentRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const professionalId = await resolveProfessionalId(req)
    const item = await assignmentService.getAssignmentForProfessional(
      String(req.params.id),
      professionalId,
    )
    res.status(200).json(successResponse(item, 'OK'))
  }),
)

professionalAssignmentRouter.post(
  '/:id/accept',
  asyncHandler(async (req, res) => {
    const professionalId = await resolveProfessionalId(req)
    const assignment = await assignmentService.acceptAssignment(
      String(req.params.id),
      professionalId,
    )
    res.status(200).json(successResponse(assignment, 'Assignment accepted'))
  }),
)

professionalAssignmentRouter.post(
  '/:id/reject',
  validate(rejectSchema),
  asyncHandler(async (req, res) => {
    const professionalId = await resolveProfessionalId(req)
    const assignment = await assignmentService.rejectAssignment(
      String(req.params.id),
      professionalId,
      req.body.reason,
    )
    res.status(200).json(successResponse(assignment, 'Assignment rejected'))
  }),
)

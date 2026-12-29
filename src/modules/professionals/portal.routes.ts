import { Router } from 'express'
import { z } from 'zod'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import { writeAudit } from '../admin/auditLog.model.js'
import { OPERATIONAL_STATES } from './professionalAccount.model.js'
import * as portalService from './portal.service.js'
import { ProfessionalAccount } from './professionalAccount.model.js'

export const professionalPortalRouter = Router()
export const adminProfessionalsRouter = Router()

professionalPortalRouter.use(authenticate, authorize('professional', 'admin'))

professionalPortalRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    const me = await portalService.getPortalMe(req.user!.id)
    res.status(200).json(successResponse(me, 'OK'))
  }),
)

professionalPortalRouter.get(
  '/me/payouts',
  asyncHandler(async (req, res) => {
    const page = req.query.page ? Number(req.query.page) : 1
    const limit = req.query.limit ? Number(req.query.limit) : 50
    const result = await portalService.getMyPayouts(req.user!.id, page, limit)
    res.status(200).json(successResponse(result, 'OK'))
  }),
)

professionalPortalRouter.get(
  '/me/availability',
  asyncHandler(async (req, res) => {
    const slots = await portalService.getAvailability(req.user!.id)
    res.status(200).json(successResponse(slots, 'OK'))
  }),
)

professionalPortalRouter.put(
  '/me/availability',
  validate(
    z.object({
      slots: z.array(
        z.object({
          dayOfWeek: z.number().int().min(0).max(6),
          startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
          endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
          isAvailable: z.boolean().optional(),
        }),
      ).max(50),
    }),
  ),
  asyncHandler(async (req, res) => {
    const slots = await portalService.putAvailability(req.user!.id, req.body.slots)
    res.status(200).json(successResponse(slots, 'Availability saved'))
  }),
)

adminProfessionalsRouter.use(authenticate, authorize('admin'))

adminProfessionalsRouter.post(
  '/:accountUserId/operational-state',
  validate(z.object({ operationalState: z.enum(OPERATIONAL_STATES) })),
  asyncHandler(async (req, res) => {
    const account = await portalService.setOperationalState(
      String(req.params.accountUserId),
      req.body.operationalState,
    )
    await writeAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'professional.operational_state',
      entityType: 'ProfessionalAccount',
      entityId: String(account._id),
      after: { operationalState: account.operationalState },
      requestId: req.requestId,
      ip: req.ip,
    })
    res.status(200).json(
      successResponse(
        {
          accountUserId: String(account.accountUserId),
          operationalState: account.operationalState,
        },
        'Operational state updated',
      ),
    )
  }),
)

adminProfessionalsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = Math.max(Number(req.query.page) || 1, 1)
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100)
    const operationalState =
      typeof req.query.operationalState === 'string' && req.query.operationalState.trim()
        ? req.query.operationalState.trim()
        : undefined
    const filter: Record<string, unknown> = {}
    if (operationalState) filter.operationalState = operationalState
    const [rows, total] = await Promise.all([
      ProfessionalAccount.find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      ProfessionalAccount.countDocuments(filter),
    ])
    res.status(200).json(
      successResponse(
        {
          items: rows.map((r) => ({
            id: String(r._id),
            accountUserId: String(r.accountUserId),
            applicationId: String(r.applicationId),
            publicProfessionalId: r.publicProfessionalId,
            operationalState: r.operationalState,
          })),
          page,
          limit,
          total,
        },
        'OK',
      ),
    )
  }),
)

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
          startTime: z.string().min(1),
          endTime: z.string().min(1),
          isAvailable: z.boolean().optional(),
        }),
      ),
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
  asyncHandler(async (_req, res) => {
    const rows = await ProfessionalAccount.find().sort({ updatedAt: -1 }).limit(100)
    res.status(200).json(
      successResponse(
        rows.map((r) => ({
          id: String(r._id),
          accountUserId: String(r.accountUserId),
          applicationId: String(r.applicationId),
          publicProfessionalId: r.publicProfessionalId,
          operationalState: r.operationalState,
        })),
        'OK',
      ),
    )
  }),
)

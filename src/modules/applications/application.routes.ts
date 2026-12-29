import { Router } from 'express'
import { z } from 'zod'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import { JOIN_ROLES } from './application.model.js'
import * as applicationService from './application.service.js'

export const applicationsRouter = Router()
export const adminApplicationsRouter = Router()

applicationsRouter.use(authenticate)

applicationsRouter.post(
  '/',
  validate(z.object({ role: z.enum(JOIN_ROLES) })),
  asyncHandler(async (req, res) => {
    const app = await applicationService.createDraft(req.user!.id, req.body.role)
    res.status(201).json(successResponse(app, 'Application draft created'))
  }),
)

applicationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const items = await applicationService.listMyApplications(req.user!.id)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

applicationsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const app = await applicationService.getMyApplication(req.user!.id, String(req.params.id))
    res.status(200).json(successResponse(app, 'OK'))
  }),
)

applicationsRouter.patch(
  '/:id',
  validate(z.object({ steps: z.record(z.string(), z.unknown()) })),
  asyncHandler(async (req, res) => {
    const app = await applicationService.updateDraftSteps(
      req.user!.id,
      String(req.params.id),
      req.body.steps,
    )
    res.status(200).json(successResponse(app, 'Application updated'))
  }),
)

applicationsRouter.post(
  '/:id/submit',
  asyncHandler(async (req, res) => {
    const app = await applicationService.submitApplication(req.user!.id, String(req.params.id))
    res.status(200).json(successResponse(app, 'Application submitted'))
  }),
)

applicationsRouter.post(
  '/:id/documents',
  validate(
    z.object({
      key: z.string().min(1),
      storageKey: z.string().min(1),
      mimeType: z.string().min(1),
      originalBytes: z.number().int().positive(),
      storedBytes: z.number().int().positive(),
      expiresAt: z.string().datetime().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const doc = await applicationService.addDocument(req.user!.id, String(req.params.id), req.body)
    res.status(201).json(successResponse(doc, 'Document registered'))
  }),
)

applicationsRouter.get(
  '/:id/documents',
  asyncHandler(async (req, res) => {
    const docs = await applicationService.listDocuments(req.user!.id, String(req.params.id))
    res.status(200).json(successResponse(docs, 'OK'))
  }),
)

adminApplicationsRouter.use(authenticate, authorize('admin'))

adminApplicationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined
    const items = await applicationService.listApplicationsAdmin(status)
    res.status(200).json(successResponse(items, 'OK'))
  }),
)

adminApplicationsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const app = await applicationService.getApplicationAdmin(String(req.params.id))
    res.status(200).json(successResponse(app, 'OK'))
  }),
)

adminApplicationsRouter.get(
  '/:id/documents',
  asyncHandler(async (req, res) => {
    const docs = await applicationService.listDocumentsAdmin(String(req.params.id))
    res.status(200).json(successResponse(docs, 'OK'))
  }),
)

adminApplicationsRouter.patch(
  '/:id/documents/:documentId',
  validate(
    z.object({
      verificationStatus: z.enum(['pending', 'verified', 'rejected']).optional(),
      expiresAt: z.string().datetime().nullable().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const updated = await applicationService.updateDocumentAdmin(
      req.user!.id,
      String(req.params.id),
      String(req.params.documentId),
      req.body,
    )
    res.status(200).json(successResponse(updated, 'Document updated'))
  }),
)

adminApplicationsRouter.post(
  '/:id/review',
  asyncHandler(async (req, res) => {
    const app = await applicationService.startReview(req.user!.id, String(req.params.id), {
      requestId: req.requestId,
      ip: req.ip,
    })
    res.status(200).json(successResponse(app, 'Under review'))
  }),
)

adminApplicationsRouter.post(
  '/:id/ask-more',
  validate(z.object({ message: z.string().min(1).max(1000) })),
  asyncHandler(async (req, res) => {
    const app = await applicationService.askMoreInfo(
      req.user!.id,
      String(req.params.id),
      req.body.message,
      { requestId: req.requestId, ip: req.ip },
    )
    res.status(200).json(successResponse(app, 'More info requested'))
  }),
)

adminApplicationsRouter.post(
  '/:id/reject',
  validate(z.object({ reason: z.string().min(1).max(1000) })),
  asyncHandler(async (req, res) => {
    const app = await applicationService.rejectApplication(
      req.user!.id,
      String(req.params.id),
      req.body.reason,
      { requestId: req.requestId, ip: req.ip },
    )
    res.status(200).json(successResponse(app, 'Application rejected'))
  }),
)

adminApplicationsRouter.post(
  '/:id/approve',
  validate(z.object({ professionalPublicId: z.string().optional() })),
  asyncHandler(async (req, res) => {
    const app = await applicationService.approveApplication(
      req.user!.id,
      String(req.params.id),
      req.body,
      { requestId: req.requestId, ip: req.ip },
    )
    res.status(200).json(successResponse(app, 'Application approved'))
  }),
)

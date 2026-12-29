import express, { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { ApiError } from '../../utils/ApiError.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import {
  ProfessionalApplication,
  ProfessionalDocument,
} from '../applications/application.model.js'
import { DiagnosticOrder } from '../diagnostics/diagnosticOrder.model.js'
import { MedicalRecord } from '../medical-records/medicalRecord.model.js'
import { Prescription } from '../prescriptions/prescription.model.js'
import { assertClinicalAccess } from '../users/familyAccess.service.js'
import {
  createSignedDownloadUrl,
  createUploadDescriptor,
  readMockObject,
  saveMockObject,
} from './objectStorage.js'

export const storageRouter = Router()

const downloadRefSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('application_document'),
    id: z.string().min(1),
    documentId: z.string().min(1),
  }),
  z.object({
    type: z.literal('diagnostic_report'),
    id: z.string().min(1),
  }),
  z.object({
    type: z.literal('medical_record'),
    id: z.string().min(1),
    documentId: z.string().min(1).optional(),
  }),
  z.object({
    type: z.literal('prescription'),
    id: z.string().min(1),
  }),
])

/** Expiring signed local dev download (no auth header required; HMAC + expiry enforced). */
storageRouter.get(
  '/mock-download',
  asyncHandler(async (req, res) => {
    const key = typeof req.query.key === 'string' ? req.query.key : ''
    const expires = Number(req.query.expires)
    const sig = typeof req.query.sig === 'string' ? req.query.sig : ''
    const mimeType =
      typeof req.query.mime === 'string' ? req.query.mime : 'application/octet-stream'
    if (!key || !sig || !Number.isFinite(expires)) {
      throw new ApiError(400, 'Missing download parameters', { code: 'VALIDATION_ERROR' })
    }
    const { bytes } = await readMockObject({ key, expires, sig, mimeType })
    res.setHeader('Content-Type', mimeType)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'private, no-store')
    res.status(200).send(bytes)
  }),
)

storageRouter.use(authenticate)

storageRouter.post(
  '/upload-url',
  validate(
    z.object({
      folder: z.enum(['applications', 'reports', 'equipment']),
      fileName: z.string().min(1).max(200),
      mimeType: z.enum(['image/jpeg', 'image/png', 'application/pdf']),
    }),
  ),
  asyncHandler(async (req, res) => {
    const descriptor = createUploadDescriptor({
      folder: req.body.folder,
      fileName: req.body.fileName,
      mimeType: req.body.mimeType,
      accountUserId: req.user!.id,
    })
    res.status(201).json(successResponse(descriptor, 'Upload URL issued'))
  }),
)

/** Local dev upload handler (authenticated + signed key + owner prefix + MIME/size bounds). */
storageRouter.put(
  '/mock-upload',
  express.raw({ type: ['image/jpeg', 'image/png', 'application/pdf'], limit: '10mb' }),
  asyncHandler(async (req, res) => {
    const key = typeof req.query.key === 'string' ? req.query.key : ''
    const expires = Number(req.query.expires)
    const sig = typeof req.query.sig === 'string' ? req.query.sig : ''
    const mimeType =
      typeof req.query.mime === 'string'
        ? req.query.mime
        : String(req.header('content-type') ?? '').split(';')[0]!.trim()
    if (!key || !sig || !Number.isFinite(expires)) {
      throw new ApiError(400, 'Missing upload parameters', { code: 'VALIDATION_ERROR' })
    }
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
    const saved = await saveMockObject({
      key,
      mimeType,
      bytes: body,
      expires,
      sig,
      accountUserId: req.user!.id,
    })
    res.status(200).json(successResponse(saved, 'Uploaded'))
  }),
)

/** Resource-scoped signed download URLs — never trusts raw client storage keys. */
storageRouter.post(
  '/download-url',
  validate(downloadRefSchema),
  asyncHandler(async (req, res) => {
    const userId = req.user!.id
    const role = req.user!.role
    const ref = req.body as z.infer<typeof downloadRefSchema>

    if (ref.type === 'application_document') {
      const app = await ProfessionalApplication.findById(ref.id)
      if (!app) {
        throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
      }
      if (role !== 'admin' && String(app.accountUserId) !== userId) {
        throw new ApiError(403, 'Not authorized to access this document', { code: 'FORBIDDEN' })
      }
      const doc = await ProfessionalDocument.findOne({
        _id: ref.documentId,
        applicationId: app._id,
      })
      if (!doc) {
        throw new ApiError(404, 'Document not found', { code: 'DOCUMENT_NOT_FOUND' })
      }
      const url = createSignedDownloadUrl(doc.storageKey, 600, { mimeType: doc.mimeType })
      res.status(200).json(successResponse(url, 'OK'))
      return
    }

    if (ref.type === 'diagnostic_report') {
      const order = await DiagnosticOrder.findById(ref.id)
      if (!order) {
        throw new ApiError(404, 'Diagnostic order not found', { code: 'DIAGNOSTIC_NOT_FOUND' })
      }
      if (role !== 'admin') {
        if (String(order.accountUserId) !== userId) {
          throw new ApiError(403, 'Not authorized to access this report', { code: 'FORBIDDEN' })
        }
        await assertClinicalAccess(userId, String(order.patientProfileId), 'view_reports')
      }
      if (!order.reportStorageKey) {
        throw new ApiError(404, 'No report attached to this order', { code: 'DOCUMENT_NOT_FOUND' })
      }
      const mimeType = order.reportStorageKey.toLowerCase().endsWith('.png')
        ? 'image/png'
        : order.reportStorageKey.toLowerCase().endsWith('.jpg') ||
            order.reportStorageKey.toLowerCase().endsWith('.jpeg')
          ? 'image/jpeg'
          : 'application/pdf'
      const url = createSignedDownloadUrl(order.reportStorageKey, 600, { mimeType })
      res.status(200).json(successResponse(url, 'OK'))
      return
    }

    if (ref.type === 'medical_record') {
      const record = await MedicalRecord.findOne({ _id: ref.id, deletedAt: null })
      if (!record) {
        throw new ApiError(404, 'Medical record not found', { code: 'RECORD_NOT_FOUND' })
      }
      if (role !== 'admin') {
        if (String(record.accountUserId) !== userId) {
          throw new ApiError(403, 'Not authorized to access this record', { code: 'FORBIDDEN' })
        }
        await assertClinicalAccess(userId, String(record.patientProfileId), 'view_records')
      }
      const selected = ref.documentId
        ? record.documentIds.find((d) => d === ref.documentId)
        : record.documentIds[0]
      if (!selected) {
        throw new ApiError(404, 'Document not found on medical record', {
          code: 'DOCUMENT_NOT_FOUND',
        })
      }
      const mimeType = selected.toLowerCase().endsWith('.png')
        ? 'image/png'
        : selected.toLowerCase().endsWith('.jpg') || selected.toLowerCase().endsWith('.jpeg')
          ? 'image/jpeg'
          : 'application/pdf'
      const url = createSignedDownloadUrl(selected, 600, { mimeType })
      res.status(200).json(successResponse(url, 'OK'))
      return
    }

    // prescription
    const rx = await Prescription.findOne({ _id: ref.id, voidedAt: null })
    if (!rx) {
      throw new ApiError(404, 'Prescription not found', { code: 'PRESCRIPTION_NOT_FOUND' })
    }
    if (role !== 'admin') {
      if (String(rx.accountUserId) !== userId) {
        throw new ApiError(403, 'Not authorized to access this prescription', {
          code: 'FORBIDDEN',
        })
      }
      await assertClinicalAccess(userId, String(rx.patientProfileId), 'view_prescriptions')
    }
    if (!rx.documentId) {
      throw new ApiError(404, 'No document attached to this prescription', {
        code: 'DOCUMENT_NOT_FOUND',
      })
    }
    const mimeType = rx.documentId.toLowerCase().endsWith('.png')
      ? 'image/png'
      : rx.documentId.toLowerCase().endsWith('.jpg') || rx.documentId.toLowerCase().endsWith('.jpeg')
        ? 'image/jpeg'
        : 'application/pdf'
    const url = createSignedDownloadUrl(rx.documentId, 600, { mimeType })
    res.status(200).json(successResponse(url, 'OK'))
  }),
)

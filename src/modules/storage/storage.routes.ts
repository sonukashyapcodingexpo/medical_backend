import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import { createSignedDownloadUrl, createUploadDescriptor } from './objectStorage.js'

export const storageRouter = Router()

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

storageRouter.post(
  '/download-url',
  validate(z.object({ key: z.string().min(1) })),
  asyncHandler(async (req, res) => {
    const url = createSignedDownloadUrl(req.body.key)
    res.status(200).json(successResponse(url, 'OK'))
  }),
)

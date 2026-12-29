import { ApiError } from '../../utils/ApiError.js'
import { writeAudit } from '../admin/auditLog.model.js'
import { User } from '../auth/user.model.js'
import { Professional } from '../catalog/professional.model.js'
import { createSignedDownloadUrl } from '../storage/objectStorage.js'
import { ProfessionalAccount } from '../professionals/professionalAccount.model.js'
import {
  ProfessionalApplication,
  ProfessionalDocument,
  type JoinRole,
} from './application.model.js'

function serializeDoc(doc: InstanceType<typeof ProfessionalDocument>) {
  const delivery = createSignedDownloadUrl(doc.storageKey, 600, { mimeType: doc.mimeType })
  return {
    id: String(doc._id),
    applicationId: String(doc.applicationId),
    key: doc.key,
    storageKey: doc.storageKey,
    mimeType: doc.mimeType,
    originalBytes: doc.originalBytes,
    storedBytes: doc.storedBytes,
    verificationStatus: doc.verificationStatus,
    expiresAt: doc.expiresAt?.toISOString?.(),
    url: delivery.url,
  }
}

async function documentsForApplication(applicationId: string) {
  const rows = await ProfessionalDocument.find({ applicationId }).sort({ createdAt: 1 })
  return rows.map(serializeDoc)
}

function serializeApp(
  doc: InstanceType<typeof ProfessionalApplication>,
  documents?: ReturnType<typeof serializeDoc>[],
) {
  return {
    id: String(doc._id),
    accountUserId: String(doc.accountUserId),
    role: doc.role,
    status: doc.status,
    steps: doc.steps,
    moreInfoRequests: doc.moreInfoRequests,
    reviewedAt: doc.reviewedAt?.toISOString?.(),
    reviewedByUserId: doc.reviewedByUserId ? String(doc.reviewedByUserId) : undefined,
    rejectionReason: doc.rejectionReason ?? undefined,
    professionalPublicId: doc.professionalPublicId ?? undefined,
    documents: documents ?? [],
    createdAt: doc.createdAt?.toISOString?.(),
    updatedAt: doc.updatedAt?.toISOString?.(),
  }
}

export async function createDraft(accountUserId: string, role: JoinRole) {
  const existing = await ProfessionalApplication.findOne({
    accountUserId,
    role,
    status: { $in: ['draft', 'submitted', 'under_review', 'more_info_required'] },
  })
  if (existing) return serializeApp(existing)

  const created = await ProfessionalApplication.create({
    accountUserId,
    role,
    status: 'draft',
    steps: {},
  })
  return serializeApp(created)
}

export async function getMyApplication(accountUserId: string, applicationId: string) {
  const app = await ProfessionalApplication.findOne({ _id: applicationId, accountUserId })
  if (!app) throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
  const documents = await documentsForApplication(String(app._id))
  return serializeApp(app, documents)
}

export async function listMyApplications(accountUserId: string) {
  const rows = await ProfessionalApplication.find({ accountUserId }).sort({ createdAt: -1 })
  return Promise.all(
    rows.map(async (app) => serializeApp(app, await documentsForApplication(String(app._id)))),
  )
}

export async function listDocuments(accountUserId: string, applicationId: string) {
  const app = await ProfessionalApplication.findOne({ _id: applicationId, accountUserId })
  if (!app) throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
  return documentsForApplication(String(app._id))
}

export async function listDocumentsAdmin(applicationId: string) {
  const app = await ProfessionalApplication.findById(applicationId)
  if (!app) throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
  return documentsForApplication(String(app._id))
}

export async function updateDraftSteps(
  accountUserId: string,
  applicationId: string,
  steps: Record<string, unknown>,
) {
  const app = await ProfessionalApplication.findOne({ _id: applicationId, accountUserId })
  if (!app) throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
  if (!['draft', 'more_info_required'].includes(app.status)) {
    throw new ApiError(409, 'Application is not editable', { code: 'APPLICATION_LOCKED' })
  }
  app.steps = { ...(app.steps as object), ...steps }
  if (app.status === 'more_info_required') {
    // stay more_info until re-submit
  }
  await app.save()
  return serializeApp(app)
}

export async function submitApplication(accountUserId: string, applicationId: string) {
  const app = await ProfessionalApplication.findOne({ _id: applicationId, accountUserId })
  if (!app) throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
  if (!['draft', 'more_info_required'].includes(app.status)) {
    throw new ApiError(409, 'Application cannot be submitted', { code: 'APPLICATION_NOT_SUBMITTABLE' })
  }
  app.status = 'submitted'
  await app.save()
  return serializeApp(app, await documentsForApplication(String(app._id)))
}

export async function addDocument(
  accountUserId: string,
  applicationId: string,
  input: {
    key: string
    storageKey: string
    mimeType: string
    originalBytes: number
    storedBytes: number
    expiresAt?: string
  },
) {
  const app = await ProfessionalApplication.findOne({ _id: applicationId, accountUserId })
  if (!app) throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
  if (!['draft', 'more_info_required', 'submitted', 'under_review'].includes(app.status)) {
    throw new ApiError(409, 'Documents cannot be added now', { code: 'APPLICATION_LOCKED' })
  }

  const allowed = ['image/jpeg', 'image/png', 'application/pdf']
  if (!allowed.includes(input.mimeType)) {
    throw new ApiError(400, 'MIME type not allowed', { code: 'INVALID_MIME' })
  }
  if (input.storedBytes > 10 * 1024 * 1024) {
    throw new ApiError(400, 'File too large', { code: 'FILE_TOO_LARGE' })
  }

  // Replace prior upload for the same document key on this application.
  await ProfessionalDocument.deleteMany({ applicationId, key: input.key })
  const doc = await ProfessionalDocument.create({
    applicationId,
    key: input.key,
    storageKey: input.storageKey,
    mimeType: input.mimeType,
    originalBytes: input.originalBytes,
    storedBytes: input.storedBytes,
    expiresAt: input.expiresAt ? new Date(input.expiresAt) : undefined,
    verificationStatus: 'pending',
  })
  return serializeDoc(doc)
}

export async function updateDocumentAdmin(
  adminUserId: string,
  applicationId: string,
  documentId: string,
  input: { verificationStatus?: 'pending' | 'verified' | 'rejected'; expiresAt?: string | null },
) {
  const doc = await ProfessionalDocument.findOne({ _id: documentId, applicationId })
  if (!doc) throw new ApiError(404, 'Document not found', { code: 'DOCUMENT_NOT_FOUND' })
  if (input.verificationStatus) doc.verificationStatus = input.verificationStatus
  if (input.expiresAt !== undefined) {
    doc.expiresAt = input.expiresAt ? new Date(input.expiresAt) : undefined
  }
  await doc.save()
  await writeAudit({
    actorUserId: adminUserId,
    actorRole: 'admin',
    action: 'application.document.update',
    entityType: 'ProfessionalDocument',
    entityId: String(doc._id),
    after: { verificationStatus: doc.verificationStatus, expiresAt: doc.expiresAt?.toISOString?.() },
  })
  return serializeDoc(doc)
}

export async function listApplicationsAdmin(status?: string) {
  const filter: Record<string, unknown> = {}
  if (status) filter.status = status
  const rows = await ProfessionalApplication.find(filter).sort({ createdAt: -1 }).limit(100)
  return Promise.all(
    rows.map(async (app) => serializeApp(app, await documentsForApplication(String(app._id)))),
  )
}

export async function getApplicationAdmin(applicationId: string) {
  const app = await ProfessionalApplication.findById(applicationId)
  if (!app) throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
  return serializeApp(app, await documentsForApplication(String(app._id)))
}

export async function startReview(
  adminUserId: string,
  applicationId: string,
  meta: { requestId?: string; ip?: string },
) {
  const app = await ProfessionalApplication.findById(applicationId)
  if (!app) throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
  if (!['submitted', 'under_review', 'more_info_required'].includes(app.status)) {
    throw new ApiError(409, 'Application not reviewable', { code: 'APPLICATION_NOT_REVIEWABLE' })
  }
  const before = app.status
  app.status = 'under_review'
  app.reviewedByUserId = adminUserId as unknown as typeof app.reviewedByUserId
  await app.save()
  await writeAudit({
    actorUserId: adminUserId,
    actorRole: 'admin',
    action: 'application.under_review',
    entityType: 'ProfessionalApplication',
    entityId: String(app._id),
    before: { status: before },
    after: { status: app.status },
    requestId: meta.requestId,
    ip: meta.ip,
  })
  return serializeApp(app)
}

export async function askMoreInfo(
  adminUserId: string,
  applicationId: string,
  message: string,
  meta: { requestId?: string; ip?: string },
) {
  const app = await ProfessionalApplication.findById(applicationId)
  if (!app) throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
  const before = app.status
  app.status = 'more_info_required'
  app.moreInfoRequests.push({ at: new Date(), byUserId: adminUserId as never, message })
  await app.save()
  await writeAudit({
    actorUserId: adminUserId,
    actorRole: 'admin',
    action: 'application.more_info_required',
    entityType: 'ProfessionalApplication',
    entityId: String(app._id),
    before: { status: before },
    after: { status: app.status, message },
    requestId: meta.requestId,
    ip: meta.ip,
  })
  return serializeApp(app)
}

export async function rejectApplication(
  adminUserId: string,
  applicationId: string,
  reason: string,
  meta: { requestId?: string; ip?: string },
) {
  const app = await ProfessionalApplication.findById(applicationId)
  if (!app) throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
  const before = app.status
  app.status = 'rejected'
  app.rejectionReason = reason
  app.reviewedAt = new Date()
  app.reviewedByUserId = adminUserId as never
  await app.save()
  await writeAudit({
    actorUserId: adminUserId,
    actorRole: 'admin',
    action: 'application.rejected',
    entityType: 'ProfessionalApplication',
    entityId: String(app._id),
    before: { status: before },
    after: { status: app.status, reason },
    requestId: meta.requestId,
    ip: meta.ip,
  })
  return serializeApp(app)
}

export async function approveApplication(
  adminUserId: string,
  applicationId: string,
  input: { professionalPublicId?: string },
  meta: { requestId?: string; ip?: string },
) {
  const app = await ProfessionalApplication.findById(applicationId)
  if (!app) throw new ApiError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' })
  if (!['submitted', 'under_review', 'more_info_required'].includes(app.status)) {
    throw new ApiError(409, 'Application cannot be approved', { code: 'APPLICATION_NOT_APPROVABLE' })
  }

  const before = app.status
  app.status = 'approved'
  app.reviewedAt = new Date()
  app.reviewedByUserId = adminUserId as never

  const steps = (app.steps ?? {}) as Record<string, unknown>
  const displayName =
    String(steps.fullName ?? steps.name ?? steps.personName ?? '').trim() || 'Professional'
  const specialty =
    String(
      steps.specialty ??
        steps.primaryQualification ??
        app.role,
    ).trim() || app.role
  const qualifications = [
    steps.primaryQualification,
    ...(Array.isArray(steps.additionalQualifications) ? steps.additionalQualifications : []),
  ]
    .map((q) => String(q ?? '').trim())
    .filter(Boolean)

  // Only carry over explicitly reviewed modes (never invent modes or default fees).
  const allowedModes = new Set(['on_call', 'video', 'home_visit', 'clinic_visit'])
  const requestedModes = Array.isArray(steps.modes)
    ? steps.modes.map(String).filter((m) => allowedModes.has(m))
    : []

  const serviceAreas = Array.isArray(steps.serviceAreas)
    ? steps.serviceAreas.map((a) => String(a ?? '').trim()).filter(Boolean)
    : []

  // Do NOT put an expiring private signed document URL into the permanent public catalog imageUrl.
  let professionalPublicId = input.professionalPublicId?.trim()
  if (professionalPublicId) {
    const pro = await Professional.findById(professionalPublicId)
    if (!pro) {
      throw new ApiError(404, 'Catalog professional not found', { code: 'PROFESSIONAL_NOT_FOUND' })
    }
    pro.accountUserId = app.accountUserId
    pro.applicationId = String(app._id)
    if (!pro.name) pro.name = displayName
    await pro.save()
  } else {
    professionalPublicId = `join_${String(app._id)}`
    const existing = await Professional.findById(professionalPublicId)
    if (existing) {
      existing.accountUserId = app.accountUserId
      existing.applicationId = String(app._id)
      existing.name = displayName
      existing.specialty = specialty
      existing.role = app.role
      if (qualifications.length) existing.qualifications = qualifications
      if (serviceAreas.length) existing.homeVisitAreas = serviceAreas
      await existing.save()
    } else {
      // Unpublished & unavailable until SuperAdmin reviews and publishes offerings, fees, and schedule.
      await Professional.create({
        _id: professionalPublicId,
        role: app.role,
        name: displayName,
        specialty,
        qualifications,
        rating: 0,
        reviewCount: 0,
        isAvailable: false,
        consultationMinutes: 15,
        modes: requestedModes,
        fees: {},
        availability: [],
        accountUserId: app.accountUserId,
        applicationId: String(app._id),
        active: false,
        homeVisitAreas: serviceAreas,
      })
    }
  }

  app.professionalPublicId = professionalPublicId
  await app.save()

  await User.findByIdAndUpdate(app.accountUserId, { $set: { role: 'professional' } })

  await ProfessionalAccount.findOneAndUpdate(
    { accountUserId: app.accountUserId },
    {
      $set: {
        applicationId: app._id,
        publicProfessionalId: app.professionalPublicId,
        operationalState: 'active',
      },
      $setOnInsert: {
        accountUserId: app.accountUserId,
        simulatedEarningsPaise: 0,
        simulatedAvailablePaise: 0,
        services: [],
      },
    },
    { upsert: true, new: true },
  )

  await writeAudit({
    actorUserId: adminUserId,
    actorRole: 'admin',
    action: 'application.approved',
    entityType: 'ProfessionalApplication',
    entityId: String(app._id),
    before: { status: before },
    after: { status: app.status, professionalPublicId: app.professionalPublicId },
    requestId: meta.requestId,
    ip: meta.ip,
  })

  return serializeApp(app)
}

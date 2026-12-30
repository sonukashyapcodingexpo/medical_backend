import { Router } from 'express'
import { z } from 'zod'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { ApiError } from '../../utils/ApiError.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import { writeAudit } from './auditLog.model.js'
import { CatalogItem } from '../catalog/catalogItem.model.js'
import { Professional } from '../catalog/professional.model.js'
import { EquipmentProduct } from '../catalog/equipmentProduct.model.js'
import { Specialty } from '../catalog/specialty.model.js'
import { specialtyIdFromName } from '../catalog/specialty.seed.js'
import { ensureDefaultSpecialties } from '../catalog/catalog.service.js'
import { PRICE_STATUSES } from '../catalog/catalog.types.js'
import { accruePayoutForCompletedBooking } from '../finance/finance.service.js'
import { Booking } from '../bookings/booking.model.js'
import { syncBookingCall } from '../calls/callLifecycle.js'
import { assertBookingTransition } from '../bookings/bookingTransitions.js'
import { Review } from '../reviews/review.model.js'
import { User } from '../auth/user.model.js'
import {
  ProfessionalApplication,
  ProfessionalDocument,
} from '../applications/application.model.js'
import { ProfessionalAccount } from '../professionals/professionalAccount.model.js'
import { createSignedDownloadUrl } from '../storage/objectStorage.js'

export const catalogAdminRouter = Router()

catalogAdminRouter.use(authenticate, authorize('admin'))

function serializeRelatedBooking(b: InstanceType<typeof Booking>) {
  return {
    id: String(b._id),
    status: b.status,
    kind: b.kind,
    mode: b.mode,
    serviceTitle: b.serviceTitle,
    patientName: b.patientName,
    scheduledDate: b.scheduledDate,
    startTime: b.scheduledSlotStart,
    endTime: b.scheduledSlotEnd,
    feeAmountPaise: b.pricePaise,
    currency: b.currency ?? 'INR',
    area: b.serviceArea ?? undefined,
    createdAt: (b as { createdAt?: Date }).createdAt?.toISOString?.(),
  }
}

const APPLICATION_SECRET_KEYS = new Set([
  'password',
  'confirmPassword',
  'passwordHash',
])

function sanitizeApplicationSteps(steps: unknown) {
  if (!steps || typeof steps !== 'object' || Array.isArray(steps)) return {}
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(steps as Record<string, unknown>)) {
    if (APPLICATION_SECRET_KEYS.has(key)) continue
    out[key] = value
  }
  return out
}

function serializeRelatedReview(r: InstanceType<typeof Review>) {
  return {
    id: String(r._id),
    bookingId: String(r.bookingId),
    rating: r.rating,
    comment: r.comment ?? undefined,
    moderationStatus: r.moderationStatus,
    createdAt: r.createdAt?.toISOString?.(),
  }
}

catalogAdminRouter.get(
  '/services',
  asyncHandler(async (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const page = Math.max(Number(req.query.page) || 1, 1)
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200)
    const filter: Record<string, unknown> = {}
    if (category) filter.category = category
    if (q) {
      const re = new RegExp(q.slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      filter.$or = [{ title: re }, { slug: re }]
    }
    const [items, total] = await Promise.all([
      CatalogItem.find(filter)
        .sort({ sort: 1, title: 1 })
        .skip((page - 1) * limit)
        .limit(limit),
      CatalogItem.countDocuments(filter),
    ])
    res.status(200).json(
      successResponse({ items: items.map((i) => i.toJSON()), page, limit, total }, 'OK'),
    )
  }),
)

catalogAdminRouter.post(
  '/services',
  validate(
    z.object({
      id: z.string().min(2).max(80).optional(),
      kind: z.string().min(1),
      slug: z.string().min(1),
      title: z.string().min(1),
      subtitle: z.string().optional(),
      description: z.string().optional(),
      category: z.string().optional(),
      pricePaise: z.number().int().nonnegative().optional(),
      priceUnit: z.string().optional(),
      priceStatus: z.enum(PRICE_STATUSES).optional(),
      active: z.boolean().optional(),
      sort: z.number().optional(),
      imageUrl: z.string().optional(),
      route: z.string().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const id = req.body.id || `svc_${Date.now()}`
    const created = await CatalogItem.create({
      _id: id,
      kind: req.body.kind,
      slug: req.body.slug,
      title: req.body.title,
      subtitle: req.body.subtitle,
      description: req.body.description,
      category: req.body.category,
      pricePaise: req.body.pricePaise ?? (req.body.kind === 'banner' ? 0 : 49900),
      priceUnit: req.body.priceUnit ?? 'from',
      priceStatus: req.body.priceStatus ?? 'confirmed',
      active: req.body.active !== false,
      sort: req.body.sort ?? 0,
      imageUrl: req.body.imageUrl,
      route: req.body.route,
    })
    await writeAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'catalog.service.create',
      entityType: 'CatalogItem',
      entityId: id,
      after: req.body,
      requestId: req.requestId,
      ip: req.ip,
    })
    res.status(201).json(successResponse(created.toJSON(), 'Created'))
  }),
)

catalogAdminRouter.get(
  '/professionals',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const page = Math.max(Number(req.query.page) || 1, 1)
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200)
    const filter: Record<string, unknown> = {}
    if (q) {
      const re = new RegExp(q.slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      filter.$or = [{ name: re }, { specialty: re }]
    }
    const [items, total] = await Promise.all([
      Professional.find(filter)
        .sort({ name: 1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Professional.countDocuments(filter),
    ])
    res.status(200).json(
      successResponse({ items: items.map((i) => i.toJSON()), page, limit, total }, 'OK'),
    )
  }),
)

catalogAdminRouter.get(
  '/professionals/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id)
    const pro = await Professional.findById(id)
    if (!pro) throw new ApiError(404, 'Professional not found', { code: 'NOT_FOUND' })

    const [bookings, reviews, portalAccount, appByLink, appByPublicId] = await Promise.all([
      Booking.find({ professionalId: id }).sort({ createdAt: -1 }).limit(40),
      Review.find({ professionalId: id }).sort({ createdAt: -1 }).limit(40),
      ProfessionalAccount.findOne({ publicProfessionalId: id }),
      pro.applicationId
        ? ProfessionalApplication.findById(pro.applicationId)
        : Promise.resolve(null),
      ProfessionalApplication.findOne({ professionalPublicId: id }),
    ])

    const application = appByLink ?? appByPublicId
    const accountUserId =
      pro.accountUserId ?? application?.accountUserId ?? portalAccount?.accountUserId

    const [account, documents, bookingCounts] = await Promise.all([
      accountUserId
        ? User.findById(accountUserId).select('name email phone role city createdAt')
        : Promise.resolve(null),
      application
        ? ProfessionalDocument.find({ applicationId: application._id }).sort({ createdAt: 1 })
        : Promise.resolve([]),
      Booking.aggregate<{ _id: string; count: number }>([
        { $match: { professionalId: id } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ])

    const bookingStats: Record<string, number> = { total: 0 }
    for (const row of bookingCounts) {
      bookingStats[row._id] = row.count
      bookingStats.total += row.count
    }

    const related = {
      account: account
        ? {
            id: String(account._id),
            name: account.name,
            email: account.email,
            phone: account.phone ?? undefined,
            role: account.role,
            city: account.city ?? undefined,
            createdAt: (account as { createdAt?: Date }).createdAt?.toISOString?.(),
          }
        : null,
      portal: portalAccount
        ? {
            id: String(portalAccount._id),
            operationalState: portalAccount.operationalState,
            applicationId: String(portalAccount.applicationId),
            services: portalAccount.services ?? [],
            simulatedEarningsPaise: portalAccount.simulatedEarningsPaise ?? 0,
            simulatedAvailablePaise: portalAccount.simulatedAvailablePaise ?? 0,
          }
        : null,
      application: application
        ? {
            id: String(application._id),
            status: application.status,
            role: application.role,
            reviewedAt: application.reviewedAt?.toISOString?.(),
            rejectionReason: application.rejectionReason ?? undefined,
            professionalPublicId: application.professionalPublicId ?? undefined,
            createdAt: application.createdAt?.toISOString?.(),
            steps: sanitizeApplicationSteps(application.steps),
            moreInfoRequests: (application.moreInfoRequests ?? []).map((item) => ({
              at: item.at?.toISOString?.() ?? undefined,
              message: item.message,
            })),
            documents: documents.map((doc) => {
              const delivery = createSignedDownloadUrl(doc.storageKey, 600, {
                mimeType: doc.mimeType,
              })
              return {
                id: String(doc._id),
                key: doc.key,
                mimeType: doc.mimeType,
                verificationStatus: doc.verificationStatus,
                url: delivery.url,
              }
            }),
          }
        : null,
      bookingStats,
      bookings: bookings.map(serializeRelatedBooking),
      reviews: reviews.map(serializeRelatedReview),
    }

    res.status(200).json(
      successResponse(
        {
          ...pro.toJSON(),
          related,
        },
        'OK',
      ),
    )
  }),
)

catalogAdminRouter.post(
  '/professionals',
  validate(
    z.object({
      id: z.string().min(2).max(80).optional(),
      name: z.string().min(1),
      specialty: z.string().min(1),
      role: z.enum(['doctor', 'nurse', 'physiotherapist']).optional(),
      qualifications: z.array(z.string()).optional(),
      experienceLabel: z.string().optional(),
      etaLabel: z.string().optional(),
      distanceKm: z.number().optional(),
      consultationMinutes: z.number().int().min(5).max(180).optional(),
      clinicAddress: z.string().optional(),
      homeVisitAreas: z.array(z.string()).optional(),
      imageUrl: z.string().optional(),
      modes: z.array(z.enum(['on_call', 'video', 'home_visit', 'clinic_visit'])).optional(),
      isAvailable: z.boolean().optional(),
      active: z.boolean().optional(),
      fees: z
        .object({
          on_call: z
            .object({ amountPaise: z.number(), priceStatus: z.enum(PRICE_STATUSES) })
            .optional(),
          video: z
            .object({ amountPaise: z.number(), priceStatus: z.enum(PRICE_STATUSES) })
            .optional(),
          home_visit: z
            .object({ amountPaise: z.number(), priceStatus: z.enum(PRICE_STATUSES) })
            .optional(),
          clinic_visit: z
            .object({ amountPaise: z.number(), priceStatus: z.enum(PRICE_STATUSES) })
            .optional(),
        })
        .optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const id = req.body.id || `pro_${Date.now()}`
    const defaultFees = {
      on_call: { amountPaise: 49900, priceStatus: 'confirmed' as const },
      video: { amountPaise: 49900, priceStatus: 'confirmed' as const },
      home_visit: { amountPaise: 79900, priceStatus: 'confirmed' as const },
      clinic_visit: { amountPaise: 69900, priceStatus: 'confirmed' as const },
    }
    const created = await Professional.create({
      _id: id,
      name: req.body.name,
      specialty: req.body.specialty,
      role: req.body.role ?? 'doctor',
      isAvailable: req.body.isAvailable !== false,
      active: req.body.active !== false,
      qualifications: req.body.qualifications ?? [],
      experienceLabel: req.body.experienceLabel,
      etaLabel: req.body.etaLabel,
      distanceKm: req.body.distanceKm,
      clinicAddress: req.body.clinicAddress,
      homeVisitAreas: req.body.homeVisitAreas ?? [],
      imageUrl: req.body.imageUrl,
      rating: 0,
      reviewCount: 0,
      consultationMinutes: req.body.consultationMinutes ?? 15,
      modes: req.body.modes?.length
        ? req.body.modes
        : ['on_call', 'video', 'home_visit', 'clinic_visit'],
      fees: { ...defaultFees, ...(req.body.fees ?? {}) },
    })
    await writeAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'catalog.professional.create',
      entityType: 'Professional',
      entityId: id,
      after: req.body,
      requestId: req.requestId,
      ip: req.ip,
    })
    res.status(201).json(successResponse(created.toJSON(), 'Created'))
  }),
)

catalogAdminRouter.get(
  '/equipment',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const page = Math.max(Number(req.query.page) || 1, 1)
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200)
    const filter: Record<string, unknown> = {}
    if (q) {
      const re = new RegExp(q.slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      filter.$or = [{ name: re }, { category: re }]
    }
    const [items, total] = await Promise.all([
      EquipmentProduct.find(filter)
        .sort({ name: 1 })
        .skip((page - 1) * limit)
        .limit(limit),
      EquipmentProduct.countDocuments(filter),
    ])
    res.status(200).json(
      successResponse({ items: items.map((i) => i.toJSON()), page, limit, total }, 'OK'),
    )
  }),
)

const equipmentBodySchema = z.object({
  id: z.string().min(2).max(80).optional(),
  name: z.string().min(1).max(120),
  subtitle: z.string().max(200).optional(),
  description: z.string().max(4000).optional(),
  category: z.enum(['Mobility', 'Monitoring', 'Respiratory', 'Beds']),
  imageUrl: z.string().url().or(z.literal('')).optional(),
  images: z.array(z.string().url()).max(8).optional(),
  modes: z.array(z.enum(['buy', 'rent'])).min(1).optional(),
  purchasePricePaise: z.number().int().positive().optional(),
  mrpPaise: z.number().int().positive().optional(),
  rentalRatesPaise: z
    .object({
      '24h': z.number().int().positive().optional(),
      '7d': z.number().int().positive().optional(),
      '30d': z.number().int().positive().optional(),
    })
    .optional(),
  depositPerUnitPaise: z.number().int().min(0).optional(),
  defaultDurationId: z.enum(['24h', '7d', '30d']).optional(),
  stock: z.number().int().min(0).optional(),
  maxQty: z.number().int().min(1).max(50).optional(),
  fulfillmentNote: z.string().max(500).optional(),
  features: z.array(z.string().min(1).max(120)).max(20).optional(),
  priceStatus: z.enum(PRICE_STATUSES).optional(),
  published: z.boolean().optional(),
})

catalogAdminRouter.post(
  '/equipment',
  validate(equipmentBodySchema),
  asyncHandler(async (req, res) => {
    const id =
      req.body.id?.trim() ||
      req.body.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60) ||
      `eq_${Date.now()}`
    const images =
      req.body.images?.filter(Boolean) ??
      (req.body.imageUrl?.trim() ? [req.body.imageUrl.trim()] : [])
    const created = await EquipmentProduct.create({
      _id: id,
      name: req.body.name.trim(),
      subtitle: req.body.subtitle?.trim() || undefined,
      description: req.body.description?.trim() || undefined,
      category: req.body.category,
      images,
      imageUrl: images[0] || req.body.imageUrl?.trim() || undefined,
      modes: req.body.modes ?? ['buy', 'rent'],
      purchasePricePaise: req.body.purchasePricePaise,
      mrpPaise: req.body.mrpPaise,
      rentalRatesPaise: req.body.rentalRatesPaise,
      depositPerUnitPaise: req.body.depositPerUnitPaise,
      defaultDurationId: req.body.defaultDurationId ?? '24h',
      stock: req.body.stock ?? 0,
      maxQty: req.body.maxQty ?? 5,
      fulfillmentNote: req.body.fulfillmentNote?.trim() || undefined,
      features: req.body.features ?? [],
      priceStatus: req.body.priceStatus ?? 'confirmed',
      published: req.body.published !== false,
    })
    await writeAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'catalog.equipment.create',
      entityType: 'EquipmentProduct',
      entityId: id,
      after: req.body,
      requestId: req.requestId,
      ip: req.ip,
    })
    res.status(201).json(successResponse(created.toJSON(), 'Created'))
  }),
)

catalogAdminRouter.patch(
  '/services/:id',
  validate(
    z.object({
      pricePaise: z.number().int().positive().optional(),
      priceStatus: z.enum(PRICE_STATUSES).optional(),
      active: z.boolean().optional(),
      title: z.string().optional(),
      subtitle: z.string().optional(),
      description: z.string().optional(),
      category: z.string().optional(),
      imageUrl: z.string().optional(),
      route: z.string().optional(),
      sort: z.number().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const $set: Record<string, unknown> = { ...req.body }
    if (typeof req.body.title === 'string') $set.title = req.body.title.trim()
    if (typeof req.body.subtitle === 'string') $set.subtitle = req.body.subtitle.trim() || undefined
    if (typeof req.body.description === 'string') {
      $set.description = req.body.description.trim() || undefined
    }
    if (typeof req.body.imageUrl === 'string') $set.imageUrl = req.body.imageUrl.trim() || undefined
    if (typeof req.body.route === 'string') $set.route = req.body.route.trim() || undefined
    const item = await CatalogItem.findByIdAndUpdate(String(req.params.id), { $set }, {
      new: true,
    })
    if (!item) throw new ApiError(404, 'Catalog item not found', { code: 'NOT_FOUND' })
    await writeAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'catalog.service.update',
      entityType: 'CatalogItem',
      entityId: String(item._id),
      after: req.body,
      requestId: req.requestId,
      ip: req.ip,
    })
    res.status(200).json(successResponse(item.toJSON(), 'Updated'))
  }),
)

catalogAdminRouter.patch(
  '/professionals/:id',
  validate(
    z.object({
      name: z.string().min(1).max(120).optional(),
      specialty: z.string().min(1).max(120).optional(),
      role: z.enum(['doctor', 'nurse', 'physiotherapist']).optional(),
      qualifications: z.array(z.string()).optional(),
      experienceLabel: z.string().optional(),
      etaLabel: z.string().optional(),
      distanceKm: z.number().optional(),
      consultationMinutes: z.number().int().min(5).max(180).optional(),
      clinicAddress: z.string().optional(),
      homeVisitAreas: z.array(z.string()).optional(),
      imageUrl: z.string().optional(),
      modes: z.array(z.enum(['on_call', 'video', 'home_visit', 'clinic_visit'])).optional(),
      isAvailable: z.boolean().optional(),
      active: z.boolean().optional(),
      fees: z
        .object({
          on_call: z
            .object({ amountPaise: z.number(), priceStatus: z.enum(PRICE_STATUSES) })
            .optional(),
          video: z
            .object({ amountPaise: z.number(), priceStatus: z.enum(PRICE_STATUSES) })
            .optional(),
          home_visit: z
            .object({ amountPaise: z.number(), priceStatus: z.enum(PRICE_STATUSES) })
            .optional(),
          clinic_visit: z
            .object({ amountPaise: z.number(), priceStatus: z.enum(PRICE_STATUSES) })
            .optional(),
        })
        .optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const $set: Record<string, unknown> = { ...req.body }
    if (typeof req.body.name === 'string') $set.name = req.body.name.trim()
    if (typeof req.body.specialty === 'string') $set.specialty = req.body.specialty.trim()
    if (typeof req.body.experienceLabel === 'string') {
      $set.experienceLabel = req.body.experienceLabel.trim() || undefined
    }
    if (typeof req.body.etaLabel === 'string') {
      $set.etaLabel = req.body.etaLabel.trim() || undefined
    }
    if (typeof req.body.clinicAddress === 'string') {
      $set.clinicAddress = req.body.clinicAddress.trim() || undefined
    }
    if (typeof req.body.imageUrl === 'string') $set.imageUrl = req.body.imageUrl.trim() || undefined
    if (req.body.fees && typeof req.body.fees === 'object') {
      const existing = await Professional.findById(String(req.params.id))
      if (!existing) throw new ApiError(404, 'Professional not found', { code: 'NOT_FOUND' })
      const priorFees =
        existing.fees && typeof existing.fees === 'object'
          ? (JSON.parse(JSON.stringify(existing.fees)) as Record<string, unknown>)
          : {}
      $set.fees = {
        ...priorFees,
        ...req.body.fees,
      }
    }
    const pro = await Professional.findByIdAndUpdate(String(req.params.id), { $set }, {
      new: true,
    })
    if (!pro) throw new ApiError(404, 'Professional not found', { code: 'NOT_FOUND' })
    await writeAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'catalog.professional.update',
      entityType: 'Professional',
      entityId: String(pro._id),
      after: req.body,
      requestId: req.requestId,
      ip: req.ip,
    })
    res.status(200).json(successResponse(pro.toJSON(), 'Updated'))
  }),
)

catalogAdminRouter.patch(
  '/equipment/:id',
  validate(equipmentBodySchema.omit({ id: true }).partial().extend({
    category: z.enum(['Mobility', 'Monitoring', 'Respiratory', 'Beds']).optional(),
    name: z.string().min(1).max(120).optional(),
  })),
  asyncHandler(async (req, res) => {
    const $set: Record<string, unknown> = { ...req.body }
    if (typeof req.body.name === 'string') $set.name = req.body.name.trim()
    if (typeof req.body.subtitle === 'string') $set.subtitle = req.body.subtitle.trim() || undefined
    if (typeof req.body.description === 'string') {
      $set.description = req.body.description.trim() || undefined
    }
    if (Array.isArray(req.body.images)) {
      $set.images = req.body.images
      $set.imageUrl = req.body.images[0] || undefined
    } else if (typeof req.body.imageUrl === 'string') {
      const url = req.body.imageUrl.trim() || undefined
      $set.imageUrl = url
      if (url) $set.images = [url]
    }
    if (typeof req.body.fulfillmentNote === 'string') {
      $set.fulfillmentNote = req.body.fulfillmentNote.trim() || undefined
    }
    const product = await EquipmentProduct.findByIdAndUpdate(
      String(req.params.id),
      { $set },
      { new: true },
    )
    if (!product) throw new ApiError(404, 'Equipment not found', { code: 'NOT_FOUND' })
    await writeAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'catalog.equipment.update',
      entityType: 'EquipmentProduct',
      entityId: String(product._id),
      after: req.body,
      requestId: req.requestId,
      ip: req.ip,
    })
    res.status(200).json(successResponse(product.toJSON(), 'Updated'))
  }),
)

catalogAdminRouter.get(
  '/specialties',
  asyncHandler(async (_req, res) => {
    await ensureDefaultSpecialties()
    const items = await Specialty.find().sort({ sort: 1, name: 1 }).limit(200)
    res.status(200).json(successResponse(items.map((i) => i.toJSON()), 'OK'))
  }),
)

catalogAdminRouter.post(
  '/specialties',
  validate(
    z.object({
      name: z.string().min(2).max(80),
      subtitle: z.string().max(160).optional(),
      active: z.boolean().optional(),
      sort: z.number().optional(),
      imageUrl: z.string().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const name = String(req.body.name).trim()
    const id = specialtyIdFromName(name) || `specialty_${Date.now()}`
    const existing = await Specialty.findById(id)
    if (existing) {
      throw new ApiError(409, 'Specialty already exists', { code: 'SPECIALTY_EXISTS' })
    }
    const created = await Specialty.create({
      _id: id,
      name,
      subtitle: req.body.subtitle?.trim() || undefined,
      active: req.body.active !== false,
      sort: req.body.sort ?? 0,
      imageUrl: req.body.imageUrl,
    })
    await writeAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'catalog.specialty.create',
      entityType: 'Specialty',
      entityId: id,
      after: req.body,
      requestId: req.requestId,
      ip: req.ip,
    })
    res.status(201).json(successResponse(created.toJSON(), 'Created'))
  }),
)

catalogAdminRouter.patch(
  '/specialties/:id',
  validate(
    z.object({
      name: z.string().min(2).max(80).optional(),
      subtitle: z.string().max(160).optional(),
      active: z.boolean().optional(),
      sort: z.number().optional(),
      imageUrl: z.string().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const $set: Record<string, unknown> = { ...req.body }
    if (typeof req.body.name === 'string') $set.name = req.body.name.trim()
    if (typeof req.body.subtitle === 'string') $set.subtitle = req.body.subtitle.trim() || undefined
    if (typeof req.body.imageUrl === 'string') $set.imageUrl = req.body.imageUrl.trim() || undefined
    const item = await Specialty.findByIdAndUpdate(String(req.params.id), { $set }, { new: true })
    if (!item) throw new ApiError(404, 'Specialty not found', { code: 'NOT_FOUND' })
    await writeAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'catalog.specialty.update',
      entityType: 'Specialty',
      entityId: String(item._id),
      after: req.body,
      requestId: req.requestId,
      ip: req.ip,
    })
    res.status(200).json(successResponse(item.toJSON(), 'Updated'))
  }),
)

/** Test/ops helper: mark booking Completed so reviews can be filed. */
catalogAdminRouter.post(
  '/bookings/:id/complete',
  asyncHandler(async (req, res) => {
    const booking = await Booking.findById(String(req.params.id))
    if (!booking) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
    assertBookingTransition(booking.status, 'Completed')
    const before = booking.status
    booking.status = 'Completed'
    booking.timeline.push({ at: new Date(), status: 'Completed', note: 'Admin completed' })
    await booking.save()
    await syncBookingCall(booking)
    await accruePayoutForCompletedBooking(String(booking._id)).catch(() => undefined)
    await writeAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'booking.complete',
      entityType: 'Booking',
      entityId: String(booking._id),
      before: { status: before },
      after: { status: 'Completed' },
      requestId: req.requestId,
      ip: req.ip,
    })
    res.status(200).json(successResponse({ id: String(booking._id), status: booking.status }, 'Completed'))
  }),
)

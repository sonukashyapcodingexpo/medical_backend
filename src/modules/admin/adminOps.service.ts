import { ApiError } from '../../utils/ApiError.js'
import { User } from '../auth/user.model.js'
import { PatientProfile } from '../users/patientProfile.model.js'
import { accruePayoutForCompletedBooking } from '../finance/finance.service.js'
import { Booking } from '../bookings/booking.model.js'
import { syncBookingCall } from '../calls/callLifecycle.js'
import {
  allowedNextBookingStatuses,
  assertBookingTransition,
} from '../bookings/bookingTransitions.js'
import { releaseInterval } from '../bookings/dayOccupancy.model.js'
import { ProfessionalApplication } from '../applications/application.model.js'
import { EquipmentOrder, serializeEquipmentOrder } from '../equipment/equipmentOrder.model.js'
import { Payment } from '../payments/payment.model.js'
import { Refund } from '../payments/refund.model.js'
import { AuditLog } from './auditLog.model.js'
import { AppSettings } from './appSettings.model.js'
import { Discount } from './discount.model.js'

export async function getMetrics() {
  const [
    bookingsByStatus,
    openApplications,
    equipmentOrders,
    refundCount,
    paymentPaid,
    userCount,
  ] = await Promise.all([
    Booking.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    ProfessionalApplication.countDocuments({
      status: { $in: ['submitted', 'under_review', 'more_info_required'] },
    }),
    EquipmentOrder.countDocuments({}),
    Refund.countDocuments({}),
    Payment.countDocuments({ status: 'paid' }),
    User.countDocuments({ deletedAt: null }),
  ])

  const bookingStatus: Record<string, number> = {}
  for (const row of bookingsByStatus) {
    bookingStatus[String(row._id)] = row.count
  }

  return {
    bookingStatus,
    openApplications,
    equipmentOrders,
    refundCount,
    paymentPaid,
    userCount,
    upcomingBookings: bookingStatus.Upcoming ?? 0,
    activeBookings: bookingStatus.Active ?? 0,
    completedBookings: bookingStatus.Completed ?? 0,
    pendingPaymentBookings: bookingStatus.PendingPayment ?? 0,
  }
}

export async function listUsers(q?: string, page = 1, limit = 50) {
  const filter: Record<string, unknown> = { deletedAt: null }
  if (q?.trim()) {
    const re = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    filter.$or = [{ name: re }, { email: re }, { phone: re }]
  }
  const safeLimit = Math.min(Math.max(limit, 1), 100)
  const safePage = Math.max(page, 1)
  const [rows, total] = await Promise.all([
    User.find(filter)
      .select('name email phone role city createdAt')
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit),
    User.countDocuments(filter),
  ])
  return {
    items: rows.map((u) => ({
      id: String(u._id),
      name: u.name,
      email: u.email,
      phone: u.phone ?? undefined,
      role: u.role,
      city: u.city ?? undefined,
      createdAt: (u as { createdAt?: Date }).createdAt?.toISOString?.(),
    })),
    page: safePage,
    limit: safeLimit,
    total,
  }
}

export async function listPatients(q?: string, page = 1, limit = 50) {
  const filter: Record<string, unknown> = { deletedAt: null }
  if (q?.trim()) {
    const re = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    filter.name = re
  }
  const safeLimit = Math.min(Math.max(limit, 1), 100)
  const safePage = Math.max(page, 1)
  const [rows, total] = await Promise.all([
    PatientProfile.find(filter)
      .sort({ updatedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit),
    PatientProfile.countDocuments(filter),
  ])
  const userIds = [...new Set(rows.map((r) => String(r.accountUserId)))]
  const users = await User.find({ _id: { $in: userIds } }).select('name email phone')
  const byId = new Map(users.map((u) => [String(u._id), u]))
  return {
    items: rows.map((p) => {
      const account = byId.get(String(p.accountUserId))
      return {
        id: String(p._id),
        name: p.name,
        relation: p.relation ?? undefined,
        age: p.age ?? undefined,
        gender: p.gender ?? undefined,
        isDefault: Boolean(p.isDefault),
        accountUserId: String(p.accountUserId),
        accountName: account?.name,
        accountEmail: account?.email,
        accountPhone: account?.phone ?? undefined,
        createdAt: (p as { createdAt?: Date }).createdAt?.toISOString?.(),
      }
    }),
    page: safePage,
    limit: safeLimit,
    total,
  }
}

export async function getPatient(id: string) {
  const p = await PatientProfile.findOne({ _id: id, deletedAt: null })
  if (!p) throw new ApiError(404, 'Patient not found', { code: 'NOT_FOUND' })
  const account = await User.findById(p.accountUserId).select('name email phone role')
  return {
    id: String(p._id),
    name: p.name,
    relation: p.relation ?? undefined,
    age: p.age ?? undefined,
    gender: p.gender ?? undefined,
    notes: p.notes ?? undefined,
    isDefault: Boolean(p.isDefault),
    isAccountHolder: Boolean(p.isAccountHolder),
    accountUserId: String(p.accountUserId),
    accountName: account?.name,
    accountEmail: account?.email,
    accountPhone: account?.phone ?? undefined,
  }
}

export async function getSettings() {
  let doc = await AppSettings.findOne({ key: 'default' })
  if (!doc) {
    const { DELHI_NCR_AREAS } = await import('../catalog/catalog.types.js')
    doc = await AppSettings.create({ key: 'default', areas: [...DELHI_NCR_AREAS] })
  } else if (!doc.areas?.length) {
    const { DELHI_NCR_AREAS } = await import('../catalog/catalog.types.js')
    doc.areas = [...DELHI_NCR_AREAS]
    await doc.save()
  }
  return {
    supportEmail: doc.supportEmail,
    emergencyPhone: doc.emergencyPhone,
    visitLengthMinutes: doc.visitLengthMinutes,
    areas: doc.areas ?? [],
    bookingHoursNote: doc.bookingHoursNote,
    platformCommissionPercent: doc.platformCommissionPercent ?? 15,
    credentialExpiryWarningDays: doc.credentialExpiryWarningDays ?? 30,
    cancelFullRefundHours: doc.cancelFullRefundHours ?? 24,
    cancelPartialRefundHours: doc.cancelPartialRefundHours ?? 6,
    cancelPartialRefundPercent: doc.cancelPartialRefundPercent ?? 50,
    rescheduleCutoffHours: doc.rescheduleCutoffHours ?? 6,
    maxReschedulesPerBooking: doc.maxReschedulesPerBooking ?? 2,
    supplierLegalName: doc.supplierLegalName ?? 'HealthHome Cares',
    supplierGstin: doc.supplierGstin ?? '',
    supplierAddress: doc.supplierAddress ?? '',
    supplierState: doc.supplierState ?? 'Delhi',
    supplierStateCode: doc.supplierStateCode ?? '07',
    defaultGstPercent: doc.defaultGstPercent ?? 18,
  }
}

export async function putSettings(input: {
  supportEmail?: string
  emergencyPhone?: string
  visitLengthMinutes?: number
  areas?: string[]
  bookingHoursNote?: string
  platformCommissionPercent?: number
  credentialExpiryWarningDays?: number
  cancelFullRefundHours?: number
  cancelPartialRefundHours?: number
  cancelPartialRefundPercent?: number
  rescheduleCutoffHours?: number
  maxReschedulesPerBooking?: number
  supplierLegalName?: string
  supplierGstin?: string
  supplierAddress?: string
  supplierState?: string
  supplierStateCode?: string
  defaultGstPercent?: number
}) {
  const doc = await AppSettings.findOneAndUpdate(
    { key: 'default' },
    {
      $set: {
        ...(input.supportEmail !== undefined ? { supportEmail: input.supportEmail } : {}),
        ...(input.emergencyPhone !== undefined ? { emergencyPhone: input.emergencyPhone } : {}),
        ...(input.visitLengthMinutes !== undefined
          ? { visitLengthMinutes: input.visitLengthMinutes }
          : {}),
        ...(input.areas !== undefined ? { areas: input.areas } : {}),
        ...(input.bookingHoursNote !== undefined
          ? { bookingHoursNote: input.bookingHoursNote }
          : {}),
        ...(input.platformCommissionPercent !== undefined
          ? { platformCommissionPercent: input.platformCommissionPercent }
          : {}),
        ...(input.credentialExpiryWarningDays !== undefined
          ? { credentialExpiryWarningDays: input.credentialExpiryWarningDays }
          : {}),
        ...(input.cancelFullRefundHours !== undefined
          ? { cancelFullRefundHours: input.cancelFullRefundHours }
          : {}),
        ...(input.cancelPartialRefundHours !== undefined
          ? { cancelPartialRefundHours: input.cancelPartialRefundHours }
          : {}),
        ...(input.cancelPartialRefundPercent !== undefined
          ? { cancelPartialRefundPercent: input.cancelPartialRefundPercent }
          : {}),
        ...(input.rescheduleCutoffHours !== undefined
          ? { rescheduleCutoffHours: input.rescheduleCutoffHours }
          : {}),
        ...(input.maxReschedulesPerBooking !== undefined
          ? { maxReschedulesPerBooking: input.maxReschedulesPerBooking }
          : {}),
        ...(input.supplierLegalName !== undefined
          ? { supplierLegalName: input.supplierLegalName }
          : {}),
        ...(input.supplierGstin !== undefined
          ? { supplierGstin: input.supplierGstin.toUpperCase() }
          : {}),
        ...(input.supplierAddress !== undefined
          ? { supplierAddress: input.supplierAddress }
          : {}),
        ...(input.supplierState !== undefined
          ? { supplierState: input.supplierState }
          : {}),
        ...(input.supplierStateCode !== undefined
          ? { supplierStateCode: input.supplierStateCode }
          : {}),
        ...(input.defaultGstPercent !== undefined
          ? { defaultGstPercent: input.defaultGstPercent }
          : {}),
      },
      $setOnInsert: { key: 'default' },
    },
    { upsert: true, new: true },
  )
  return {
    supportEmail: doc!.supportEmail,
    emergencyPhone: doc!.emergencyPhone,
    visitLengthMinutes: doc!.visitLengthMinutes,
    areas: doc!.areas ?? [],
    bookingHoursNote: doc!.bookingHoursNote,
    platformCommissionPercent: doc!.platformCommissionPercent ?? 15,
    credentialExpiryWarningDays: doc!.credentialExpiryWarningDays ?? 30,
    cancelFullRefundHours: doc!.cancelFullRefundHours ?? 24,
    cancelPartialRefundHours: doc!.cancelPartialRefundHours ?? 6,
    cancelPartialRefundPercent: doc!.cancelPartialRefundPercent ?? 50,
    rescheduleCutoffHours: doc!.rescheduleCutoffHours ?? 6,
    maxReschedulesPerBooking: doc!.maxReschedulesPerBooking ?? 2,
    supplierLegalName: doc!.supplierLegalName ?? 'HealthHome Cares',
    supplierGstin: doc!.supplierGstin ?? '',
    supplierAddress: doc!.supplierAddress ?? '',
    supplierState: doc!.supplierState ?? 'Delhi',
    supplierStateCode: doc!.supplierStateCode ?? '07',
    defaultGstPercent: doc!.defaultGstPercent ?? 18,
  }
}

function serializeBooking(b: InstanceType<typeof Booking>) {
  return {
    id: String(b._id),
    status: b.status,
    kind: b.kind,
    mode: b.mode,
    serviceTitle: b.serviceTitle,
    patientDisplayName: b.patientName,
    professionalId: b.professionalId ?? undefined,
    professionalName: b.professionalName ?? undefined,
    scheduledDate: b.scheduledDate,
    startTime: b.scheduledSlotStart,
    endTime: b.scheduledSlotEnd,
    feeAmountPaise: b.pricePaise,
    currency: b.currency ?? 'INR',
    area: b.serviceArea ?? undefined,
    addressLine: b.addressLine ?? undefined,
    accountUserId: String(b.accountUserId),
    patientProfileId: String(b.patientProfileId),
    allowedNextStatuses: allowedNextBookingStatuses(b.status),
    timeline: b.timeline,
    createdAt: (b as { createdAt?: Date }).createdAt?.toISOString?.(),
  }
}

export async function listBookings(query: {
  status?: string
  q?: string
  page?: number
  limit?: number
}) {
  const filter: Record<string, unknown> = {}
  if (query.status) filter.status = query.status
  if (query.q?.trim()) {
    const re = new RegExp(query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    filter.$or = [{ patientName: re }, { serviceTitle: re }, { professionalName: re }]
  }
  const limit = Math.min(Math.max(query.limit ?? 50, 1), 100)
  const page = Math.max(query.page ?? 1, 1)
  const [items, total] = await Promise.all([
    Booking.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Booking.countDocuments(filter),
  ])
  return { items: items.map(serializeBooking), total, page, limit }
}

export async function getBooking(id: string) {
  const b = await Booking.findById(id)
  if (!b) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  return serializeBooking(b)
}

export async function cancelBooking(id: string, adminUserId: string, reason?: string) {
  const b = await Booking.findById(id)
  if (!b) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  assertBookingTransition(b.status, 'Cancelled')
  const before = b.status
  b.status = 'Cancelled'
  const why = reason?.trim() || 'Cancelled by admin'
  b.cancelReason = why
  b.timeline.push({
    at: new Date(),
    status: 'Cancelled',
    note: `${why} (cancel ≠ automatic refund)`,
  })
  await b.save()
  await syncBookingCall(b)
  await releaseInterval({
    professionalId: b.professionalId,
    scheduledDate: b.scheduledDate,
    bookingId: String(b._id),
  })
  await AuditLog.create({
    actorUserId: adminUserId,
    actorRole: 'admin',
    action: 'booking.cancel',
    entityType: 'Booking',
    entityId: String(b._id),
    before: { status: before },
    after: { status: 'Cancelled', reason },
  })
  return serializeBooking(b)
}

export async function setBookingStatus(id: string, status: string, adminUserId: string) {
  const allowed = ['Upcoming', 'Active', 'Completed'] as const
  if (!allowed.includes(status as (typeof allowed)[number])) {
    throw new ApiError(400, 'Invalid status', { code: 'VALIDATION_ERROR' })
  }
  const b = await Booking.findById(id)
  if (!b) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  const next = status as (typeof allowed)[number]
  assertBookingTransition(b.status, next)
  const before = b.status
  b.status = next
  b.timeline.push({ at: new Date(), status: next, note: `Admin set status to ${next}` })
  await b.save()
  if (next === 'Completed') {
    await syncBookingCall(b)
    await accruePayoutForCompletedBooking(String(b._id)).catch(() => undefined)
  }
  await AuditLog.create({
    actorUserId: adminUserId,
    actorRole: 'admin',
    action: 'booking.status',
    entityType: 'Booking',
    entityId: String(b._id),
    before: { status: before },
    after: { status: next },
  })
  return serializeBooking(b)
}

export async function financeOverview() {
  const [paidAgg, refundAgg, bookingCount, orderCount] = await Promise.all([
    Payment.aggregate([
      { $match: { status: 'paid' } },
      { $group: { _id: null, totalPaise: { $sum: '$amountPaise' }, count: { $sum: 1 } } },
    ]),
    Refund.aggregate([
      { $group: { _id: null, totalPaise: { $sum: '$amountPaise' }, count: { $sum: 1 } } },
    ]),
    Booking.countDocuments({}),
    EquipmentOrder.countDocuments({}),
  ])
  const paid = paidAgg[0] ?? { totalPaise: 0, count: 0 }
  const refunded = refundAgg[0] ?? { totalPaise: 0, count: 0 }
  return {
    grossPaidPaise: paid.totalPaise ?? 0,
    paidCount: paid.count ?? 0,
    refundedPaise: refunded.totalPaise ?? 0,
    refundCount: refunded.count ?? 0,
    netPaise: (paid.totalPaise ?? 0) - (refunded.totalPaise ?? 0),
    bookingCount,
    equipmentOrderCount: orderCount,
    note: 'Aggregated from payments and refunds. Commission ledger not configured.',
  }
}

export async function listTransactions() {
  const rows = await Payment.find().sort({ createdAt: -1 }).limit(100)
  return rows.map((p) => {
    const id = String(p._id)
    return {
      id,
      maskedId: id.length > 4 ? `****${id.slice(-4)}` : '****',
      status: p.status,
      amountPaise: p.amountPaise,
      currency: p.currency ?? 'INR',
      targetType: p.targetType,
      targetId: p.targetId,
      createdAt: (p as { createdAt?: Date }).createdAt?.toISOString?.(),
    }
  })
}

export function emptyFinanceCollection(kind: 'invoices' | 'payouts') {
  return {
    items: [] as unknown[],
    message:
      kind === 'invoices'
        ? 'Invoices ledger is not configured yet.'
        : 'Payouts ledger is not configured yet.',
  }
}

export async function listAudit(input: { page?: number; limit?: number } = {}) {
  const page = Math.max(input.page ?? 1, 1)
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200)
  const [rows, total] = await Promise.all([
    AuditLog.find()
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    AuditLog.countDocuments({}),
  ])
  return {
    items: rows.map((r) => ({
      id: String(r._id),
      actorUserId: String(r.actorUserId),
      actorRole: r.actorRole,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      createdAt: (r as { createdAt?: Date }).createdAt?.toISOString?.(),
    })),
    page,
    limit,
    total,
  }
}

export function accessMatrix() {
  return {
    roles: [
      {
        role: 'admin',
        capabilities: [
          'applications.review',
          'bookings.assign',
          'catalog.edit',
          'finance.refund',
          'users.read',
          'settings.write',
        ],
      },
      {
        role: 'professional',
        capabilities: ['assignments.respond', 'availability.write', 'messages.send'],
      },
      {
        role: 'patient',
        capabilities: ['bookings.create', 'payments.pay', 'messages.send', 'profile.write'],
      },
    ],
  }
}

function serializeDiscount(d: InstanceType<typeof Discount>) {
  return {
    id: String(d._id),
    code: d.code,
    label: d.label,
    type: d.type,
    value: d.value,
    active: d.active,
    startsAt: d.startsAt?.toISOString?.(),
    endsAt: d.endsAt?.toISOString?.(),
  }
}

export async function listDiscounts() {
  const rows = await Discount.find({ deletedAt: null }).sort({ createdAt: -1 }).limit(100)
  return rows.map(serializeDiscount)
}

export async function createDiscount(input: {
  code: string
  label: string
  type: 'percent' | 'flat_paise'
  value: number
  active?: boolean
}) {
  if (!input.code.trim() || !input.label.trim()) {
    throw new ApiError(400, 'Code and label required', { code: 'VALIDATION_ERROR' })
  }
  if (input.type === 'percent' && (input.value < 1 || input.value > 100)) {
    throw new ApiError(400, 'Percent must be 1–100', { code: 'VALIDATION_ERROR' })
  }
  const created = await Discount.create({
    code: input.code.trim().toUpperCase(),
    label: input.label.trim(),
    type: input.type,
    value: input.value,
    active: input.active !== false,
  })
  return serializeDiscount(created)
}

export async function patchDiscount(
  id: string,
  input: Partial<{ label: string; value: number; active: boolean }>,
) {
  const d = await Discount.findOne({ _id: id, deletedAt: null })
  if (!d) throw new ApiError(404, 'Discount not found', { code: 'NOT_FOUND' })
  if (input.label !== undefined) d.label = input.label
  if (input.value !== undefined) d.value = input.value
  if (input.active !== undefined) d.active = input.active
  await d.save()
  return serializeDiscount(d)
}

export async function deleteDiscount(id: string) {
  const d = await Discount.findOne({ _id: id, deletedAt: null })
  if (!d) throw new ApiError(404, 'Discount not found', { code: 'NOT_FOUND' })
  d.deletedAt = new Date()
  d.active = false
  await d.save()
  return { ok: true }
}

export async function listEquipmentOrders(input: {
  page?: number
  limit?: number
  status?: string
} = {}) {
  const page = Math.max(input.page ?? 1, 1)
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100)
  const filter: Record<string, unknown> = {}
  if (input.status) filter.fulfillmentStatus = input.status
  const [rows, total] = await Promise.all([
    EquipmentOrder.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    EquipmentOrder.countDocuments(filter),
  ])
  return {
    items: rows.map(serializeEquipmentOrder),
    page,
    limit,
    total,
  }
}

export async function getEquipmentOrder(id: string) {
  const o = await EquipmentOrder.findById(id)
  if (!o) throw new ApiError(404, 'Order not found', { code: 'NOT_FOUND' })
  return serializeEquipmentOrder(o)
}

export async function setEquipmentOrderStatus(id: string, status: string, adminUserId: string) {
  const allowed = ['scheduled', 'packed', 'out_for_delivery', 'delivered', 'cancelled']
  if (!allowed.includes(status)) {
    throw new ApiError(400, 'Invalid fulfilment status', { code: 'VALIDATION_ERROR' })
  }
  const o = await EquipmentOrder.findById(id)
  if (!o) throw new ApiError(404, 'Order not found', { code: 'NOT_FOUND' })
  o.fulfillmentStatus = status as typeof o.fulfillmentStatus
  o.statusHistory.push({ status, at: new Date(), note: 'Admin update' })
  await o.save()
  await AuditLog.create({
    actorUserId: adminUserId,
    actorRole: 'admin',
    action: 'equipment_order.status',
    entityType: 'EquipmentOrder',
    entityId: String(o._id),
    after: { status },
  })
  return serializeEquipmentOrder(o)
}

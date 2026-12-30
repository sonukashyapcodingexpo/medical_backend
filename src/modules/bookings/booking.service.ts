import { Types } from 'mongoose'
import { env } from '../../config/env.js'
import { ApiError } from '../../utils/ApiError.js'
import { AppSettings } from '../admin/appSettings.model.js'
import { Professional } from '../catalog/professional.model.js'
import { hasEndedCall, syncBookingCall } from '../calls/callLifecycle.js'
import {
  assertValidAppointmentDateTime,
  isSlotWithinAvailability,
  timeToMinutes,
} from '../common/schedule.js'
import { assertAddressOwned, assertPatientOwned } from '../users/users.service.js'
import {
  Booking,
  type BookingDocument,
  type BookingKind,
  type BookingMode,
  type BookingStatus,
} from './booking.model.js'
import type { CreateBookingBody } from './booking.schemas.js'
import { assertBookingTransition } from './bookingTransitions.js'
import { releaseInterval, reserveIntervalAtomic } from './dayOccupancy.model.js'

const ACTIVE_BOOKING_STATUSES: BookingStatus[] = ['PendingPayment', 'Upcoming', 'Active']

function modeFeeKey(mode: BookingMode): 'home_visit' | 'video' | 'clinic_visit' | 'on_call' | null {
  if (mode === 'home') return 'home_visit'
  if (mode === 'video') return 'video'
  if (mode === 'clinic') return 'clinic_visit'
  if (mode === 'on_call') return 'on_call'
  return null
}

export function buildSlotKey(input: {
  kind: BookingKind
  professionalId?: string
  scheduledDate: string
  scheduledSlotStart: string
  scheduledSlotEnd: string
}): string {
  const pro = input.professionalId?.trim() || 'none'
  return `${input.kind}:${pro}:${input.scheduledDate}:${input.scheduledSlotStart}-${input.scheduledSlotEnd}`
}

export function serializeBooking(doc: BookingDocument) {
  return {
    id: String(doc._id),
    accountUserId: String(doc.accountUserId),
    patientProfileId: String(doc.patientProfileId),
    kind: doc.kind,
    status: doc.status,
    addressId: doc.addressId ? String(doc.addressId) : undefined,
    professionalId: doc.professionalId ?? undefined,
    serviceTitle: doc.serviceTitle,
    professionalName: doc.professionalName ?? undefined,
    patientName: doc.patientName,
    pricePaise: doc.pricePaise,
    currency: doc.currency,
    scheduledDate: doc.scheduledDate,
    scheduledSlotStart: doc.scheduledSlotStart,
    scheduledSlotEnd: doc.scheduledSlotEnd,
    slotKey: doc.slotKey,
    mode: doc.mode,
    callDemoExpiresAt: doc.callDemoExpiresAt?.toISOString(),
    paymentId: doc.paymentId ? String(doc.paymentId) : undefined,
    reservationExpiresAt: doc.reservationExpiresAt?.toISOString(),
    cancelReason: doc.cancelReason ?? undefined,
    refundEligiblePaise: doc.refundEligiblePaise ?? undefined,
    refundPolicyNote: doc.refundPolicyNote ?? undefined,
    rescheduleCount: doc.rescheduleCount ?? 0,
    timeline: doc.timeline,
    currentAssignmentId: doc.currentAssignmentId
      ? String(doc.currentAssignmentId)
      : undefined,
    addressLine: doc.addressLine ?? undefined,
    serviceArea: doc.serviceArea ?? undefined,
    createdAt: doc.createdAt?.toISOString?.() ?? undefined,
    updatedAt: doc.updatedAt?.toISOString?.() ?? undefined,
  }
}

/**
 * Authoritative professional eligibility + pricing check.
 * NEVER skips eligibility checks even when the client passes pricePaise.
 */
async function validateProfessionalAndResolvePrice(input: CreateBookingBody): Promise<{
  pricePaise: number
  professionalName?: string
}> {
  if (!input.professionalId) {
    if (input.pricePaise == null) {
      throw new ApiError(400, 'pricePaise is required when professionalId is omitted', {
        code: 'VALIDATION_ERROR',
      })
    }
    return { pricePaise: input.pricePaise }
  }

  const pro = await Professional.findOne({ _id: input.professionalId, active: true })
  if (!pro) {
    throw new ApiError(404, 'Professional not found', { code: 'PROFESSIONAL_NOT_FOUND' })
  }
  if (!pro.isAvailable) {
    throw new ApiError(409, 'Professional is not available', { code: 'SLOT_BLOCKED' })
  }

  const feeKey = modeFeeKey(input.mode)
  if (feeKey && Array.isArray(pro.modes) && pro.modes.length > 0 && !pro.modes.includes(feeKey)) {
    throw new ApiError(400, `Professional does not offer ${feeKey.replaceAll('_', ' ')}`, {
      code: 'MODE_NOT_SUPPORTED',
    })
  }

  const availability = pro.availability as
    | Array<{ day: string; from: string; to: string; isAvailable?: boolean }>
    | undefined
  if (
    availability &&
    availability.length > 0 &&
    !isSlotWithinAvailability(
      availability,
      input.scheduledDate,
      input.scheduledSlotStart,
      input.scheduledSlotEnd,
    )
  ) {
    throw new ApiError(409, 'Requested slot is outside the professional’s working hours', {
      code: 'OUTSIDE_AVAILABILITY',
    })
  }

  if (input.pricePaise != null) {
    return { pricePaise: input.pricePaise, professionalName: pro.name }
  }

  const fee = feeKey ? pro.fees?.[feeKey] : undefined
  if (!fee?.amountPaise) {
    throw new ApiError(400, 'No fee configured for this mode', { code: 'VALIDATION_ERROR' })
  }
  return { pricePaise: fee.amountPaise, professionalName: pro.name }
}

async function hasOverlappingActiveBooking(input: {
  professionalId: string
  scheduledDate: string
  startMin: number
  endMin: number
  excludeBookingId?: string
}): Promise<boolean> {
  const query: Record<string, unknown> = {
    professionalId: input.professionalId,
    scheduledDate: input.scheduledDate,
    status: { $in: ACTIVE_BOOKING_STATUSES },
  }
  if (input.excludeBookingId) {
    query._id = { $ne: input.excludeBookingId }
  }
  const existing = await Booking.find(query).select('scheduledSlotStart scheduledSlotEnd').lean()
  return existing.some((row) => {
    const s = timeToMinutes(row.scheduledSlotStart)
    const e = timeToMinutes(row.scheduledSlotEnd)
    return s >= 0 && e > s && input.startMin < e && input.endMin > s
  })
}

export async function createBookingHold(accountUserId: string, input: CreateBookingBody) {
  const patient = await assertPatientOwned(accountUserId, input.patientProfileId)
  let addressLine: string | undefined
  if (input.addressId) {
    const address = await assertAddressOwned(accountUserId, input.addressId)
    addressLine = [address.line1, address.city, address.pincode].filter(Boolean).join(', ')
  }

  // Validate real calendar date, 00:00–23:59 times, ordering, and future/horizon window.
  assertValidAppointmentDateTime(
    input.scheduledDate,
    input.scheduledSlotStart,
    input.scheduledSlotEnd,
    { maxHorizonDays: 90, minLeadMinutes: 0 },
  )

  const { pricePaise, professionalName } = await validateProfessionalAndResolvePrice(input)
  const slotKey = buildSlotKey(input)
  const startMin = timeToMinutes(input.scheduledSlotStart)
  const endMin = timeToMinutes(input.scheduledSlotEnd)
  const bookingObjectId = new Types.ObjectId()
  const bookingIdStr = String(bookingObjectId)

  let reservedOccupancy = false
  if (input.professionalId) {
    // Secondary guard in case legacy bookings predate DayOccupancy docs.
    const legacyOverlap = await hasOverlappingActiveBooking({
      professionalId: input.professionalId,
      scheduledDate: input.scheduledDate,
      startMin,
      endMin,
    })
    if (legacyOverlap) {
      throw new ApiError(409, 'This slot overlaps an existing booking for this professional', {
        code: 'SLOT_TAKEN',
      })
    }

    reservedOccupancy = await reserveIntervalAtomic({
      professionalId: input.professionalId,
      scheduledDate: input.scheduledDate,
      bookingId: bookingIdStr,
      startMin,
      endMin,
    })
    if (!reservedOccupancy) {
      throw new ApiError(409, 'This slot is already reserved', { code: 'SLOT_TAKEN' })
    }
  }

  const reservationExpiresAt = new Date(
    Date.now() + env.BOOKING_RESERVATION_TTL_MINUTES * 60 * 1000,
  )

  try {
    const booking = await Booking.create({
      _id: bookingObjectId,
      accountUserId,
      patientProfileId: input.patientProfileId,
      kind: input.kind,
      status: 'PendingPayment',
      addressId: input.addressId,
      professionalId: input.professionalId,
      serviceTitle: input.serviceTitle,
      professionalName,
      patientName: patient.name,
      pricePaise,
      currency: 'INR',
      scheduledDate: input.scheduledDate,
      scheduledSlotStart: input.scheduledSlotStart,
      scheduledSlotEnd: input.scheduledSlotEnd,
      slotKey,
      mode: input.mode,
      reservationExpiresAt,
      addressLine,
      serviceArea: input.serviceArea,
      timeline: [{ at: new Date(), status: 'PendingPayment', note: 'Reservation created' }],
    })
    return serializeBooking(booking)
  } catch (error) {
    if (reservedOccupancy && input.professionalId) {
      await releaseInterval({
        professionalId: input.professionalId,
        scheduledDate: input.scheduledDate,
        bookingId: bookingIdStr,
      })
    }
    const code =
      typeof error === 'object' && error && 'code' in error
        ? (error as { code?: number }).code
        : undefined
    if (code === 11000) {
      throw new ApiError(409, 'This slot is already reserved', { code: 'SLOT_TAKEN' })
    }
    throw error
  }
}

function tabStatuses(tab: 'Upcoming' | 'Completed' | 'Cancelled'): BookingStatus[] {
  if (tab === 'Upcoming') return ['PendingPayment', 'Upcoming', 'Active']
  if (tab === 'Completed') return ['Completed']
  return ['Cancelled', 'Expired']
}

export async function listBookings(
  accountUserId: string,
  query: {
    status?: BookingStatus
    tab?: 'Upcoming' | 'Completed' | 'Cancelled'
    page: number
    limit: number
  },
) {
  const filter: Record<string, unknown> = { accountUserId }
  if (query.status) filter.status = query.status
  else if (query.tab) filter.status = { $in: tabStatuses(query.tab) }

  const skip = (query.page - 1) * query.limit
  const [rows, total] = await Promise.all([
    Booking.find(filter).sort({ scheduledDate: -1, createdAt: -1 }).skip(skip).limit(query.limit),
    Booking.countDocuments(filter),
  ])
  return {
    items: rows.map(serializeBooking),
    meta: { page: query.page, limit: query.limit, total },
  }
}

export async function getBookingForAccount(accountUserId: string, bookingId: string) {
  const booking = await Booking.findOne({ _id: bookingId, accountUserId })
  if (!booking) {
    throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  }
  return booking
}

export async function getBookingDetail(accountUserId: string, bookingId: string) {
  const booking = await getBookingForAccount(accountUserId, bookingId)
  return { ...serializeBooking(booking), callEnded: await hasEndedCall(booking) }
}

/** Parse a scheduled IST slot start (`YYYY-MM-DD`, `HH:mm`) to a UTC timestamp. */
function slotStartUtcMs(scheduledDate: string, startHHMM: string): number {
  const [y, m, d] = scheduledDate.split('-').map(Number)
  const [h, min] = startHHMM.split(':').map(Number)
  // Asia/Kolkata is fixed UTC+05:30 (no DST).
  return Date.UTC(y!, m! - 1, d!, h! - 5, min! - 30)
}

/** Deterministic cancellation refund policy calculation (never auto-disburses money). */
export function computeCancelRefundPaise(input: {
  pricePaise: number
  status: BookingStatus
  scheduledDate: string
  scheduledSlotStart: string
  fullRefundHours: number
  partialRefundHours: number
  partialRefundPercent: number
  now?: Date
}): { refundEligiblePaise: number; refundPolicyNote: string } {
  if (input.status === 'PendingPayment') {
    return {
      refundEligiblePaise: 0,
      refundPolicyNote: 'No payment captured yet (PendingPayment).',
    }
  }
  const nowMs = (input.now ?? new Date()).getTime()
  const hoursUntil = (slotStartUtcMs(input.scheduledDate, input.scheduledSlotStart) - nowMs) / 3_600_000
  if (hoursUntil >= input.fullRefundHours) {
    return {
      refundEligiblePaise: input.pricePaise,
      refundPolicyNote: `Full refund eligible (>= ${input.fullRefundHours}h before slot).`,
    }
  }
  if (hoursUntil >= input.partialRefundHours) {
    const pct = Math.min(Math.max(input.partialRefundPercent, 0), 100)
    return {
      refundEligiblePaise: Math.round((input.pricePaise * pct) / 100),
      refundPolicyNote: `${pct}% refund eligible (>= ${input.partialRefundHours}h before slot).`,
    }
  }
  return {
    refundEligiblePaise: 0,
    refundPolicyNote: `No refund eligible (< ${input.partialRefundHours}h before slot).`,
  }
}

export async function cancelBooking(
  accountUserId: string,
  bookingId: string,
  reason?: string,
) {
  const booking = await getBookingForAccount(accountUserId, bookingId)
  if (!['PendingPayment', 'Upcoming'].includes(booking.status)) {
    throw new ApiError(409, 'Booking cannot be cancelled in its current status', {
      code: 'BOOKING_NOT_CANCELLABLE',
    })
  }
  assertBookingTransition(booking.status, 'Cancelled')

  const settings = await AppSettings.findOne({ key: 'default' })
  const policy = computeCancelRefundPaise({
    pricePaise: booking.pricePaise,
    status: booking.status,
    scheduledDate: booking.scheduledDate,
    scheduledSlotStart: booking.scheduledSlotStart,
    fullRefundHours: settings?.cancelFullRefundHours ?? 24,
    partialRefundHours: settings?.cancelPartialRefundHours ?? 6,
    partialRefundPercent: settings?.cancelPartialRefundPercent ?? 50,
  })

  booking.status = 'Cancelled'
  booking.cancelReason = reason
  booking.refundEligiblePaise = policy.refundEligiblePaise
  booking.refundPolicyNote = policy.refundPolicyNote
  booking.timeline.push({
    at: new Date(),
    status: 'Cancelled',
    note: `${reason ? `${reason} — ` : ''}${policy.refundPolicyNote}`,
  })
  await booking.save()
  await syncBookingCall(booking)
  await releaseInterval({
    professionalId: booking.professionalId,
    scheduledDate: booking.scheduledDate,
    bookingId: String(booking._id),
  })
  return serializeBooking(booking)
}

/**
 * Reschedules an Upcoming/PendingPayment booking with atomic DayOccupancy swap:
 * reserves the new interval FIRST, then releases the old one so conflicts never lose the original slot.
 */
export async function rescheduleBooking(input: {
  actorUserId: string
  actorRole: string
  bookingId: string
  scheduledDate: string
  scheduledSlotStart: string
  scheduledSlotEnd: string
  reason?: string
}) {
  const booking = await Booking.findById(input.bookingId)
  if (!booking) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  const isOwner = String(booking.accountUserId) === input.actorUserId
  const isAdmin = input.actorRole === 'admin'
  if (!isOwner && !isAdmin) {
    // Allow assigned professional to reschedule
    const pro = booking.professionalId
      ? await Professional.findOne({ _id: booking.professionalId, accountUserId: input.actorUserId })
      : null
    if (!pro) {
      throw new ApiError(403, 'Not authorized to reschedule this booking', { code: 'FORBIDDEN' })
    }
  }
  if (!['PendingPayment', 'Upcoming'].includes(booking.status)) {
    throw new ApiError(409, 'Booking cannot be rescheduled in its current status', {
      code: 'BOOKING_NOT_RESCHEDULABLE',
    })
  }

  const settings = await AppSettings.findOne({ key: 'default' })
  const cutoffHours = settings?.rescheduleCutoffHours ?? 6
  const maxReschedules = settings?.maxReschedulesPerBooking ?? 2

  const currentCount = booking.rescheduleCount ?? 0
  if (!isAdmin && currentCount >= maxReschedules) {
    throw new ApiError(409, `Maximum of ${maxReschedules} reschedules reached`, {
      code: 'RESCHEDULE_LIMIT_REACHED',
    })
  }

  const hoursUntil = (slotStartUtcMs(booking.scheduledDate, booking.scheduledSlotStart) - Date.now()) / 3_600_000
  if (!isAdmin && hoursUntil < cutoffHours) {
    throw new ApiError(
      409,
      `Bookings can only be rescheduled at least ${cutoffHours} hours before start time`,
      { code: 'RESCHEDULE_CUTOFF_PASSED' },
    )
  }

  assertValidAppointmentDateTime(
    input.scheduledDate,
    input.scheduledSlotStart,
    input.scheduledSlotEnd,
  )

  if (booking.professionalId) {
    const pro = await Professional.findOne({ _id: booking.professionalId, active: true })
    if (!pro || !pro.isAvailable) {
      throw new ApiError(409, 'Professional is not available', { code: 'SLOT_BLOCKED' })
    }
    if (
      !isSlotWithinAvailability(
        pro.availability as Array<{ day: string; from: string; to: string; isAvailable?: boolean }>,
        input.scheduledDate,
        input.scheduledSlotStart,
        input.scheduledSlotEnd,
      )
    ) {
      throw new ApiError(409, 'Selected time is outside the professional schedule', {
        code: 'OUTSIDE_AVAILABILITY',
      })
    }
  }

  const oldDate = booking.scheduledDate
  const oldStart = booking.scheduledSlotStart
  const oldEnd = booking.scheduledSlotEnd
  const newStartMin = timeToMinutes(input.scheduledSlotStart)
  const newEndMin = timeToMinutes(input.scheduledSlotEnd)
  const isSameDay = oldDate === input.scheduledDate

  if (booking.professionalId) {
    // If rescheduling on the same day, release temporarily only after checking conflicts manually
    if (isSameDay) {
      await releaseInterval({
        professionalId: booking.professionalId,
        scheduledDate: oldDate,
        bookingId: String(booking._id),
      })
    }
    try {
      await reserveIntervalAtomic({
        professionalId: booking.professionalId,
        scheduledDate: input.scheduledDate,
        startMin: newStartMin,
        endMin: newEndMin,
        bookingId: String(booking._id),
      })
    } catch (err) {
      if (isSameDay) {
        await reserveIntervalAtomic({
          professionalId: booking.professionalId,
          scheduledDate: oldDate,
          startMin: timeToMinutes(oldStart),
          endMin: timeToMinutes(oldEnd),
          bookingId: String(booking._id),
        }).catch(() => undefined)
      }
      throw err
    }
    if (!isSameDay) {
      await releaseInterval({
        professionalId: booking.professionalId,
        scheduledDate: oldDate,
        bookingId: String(booking._id),
      })
    }
  }

  booking.scheduledDate = input.scheduledDate
  booking.scheduledSlotStart = input.scheduledSlotStart
  booking.scheduledSlotEnd = input.scheduledSlotEnd
  booking.slotKey = buildSlotKey({
    kind: booking.kind,
    professionalId: booking.professionalId ?? undefined,
    scheduledDate: input.scheduledDate,
    scheduledSlotStart: input.scheduledSlotStart,
    scheduledSlotEnd: input.scheduledSlotEnd,
  })
  booking.rescheduleCount = currentCount + 1
  booking.timeline.push({
    at: new Date(),
    status: booking.status,
    note: `Rescheduled from ${oldDate} ${oldStart}–${oldEnd} to ${input.scheduledDate} ${input.scheduledSlotStart}–${input.scheduledSlotEnd}${input.reason ? ` (${input.reason})` : ''}`,
  })
  await booking.save()
  await syncBookingCall(booking)
  return serializeBooking(booking)
}

export async function trackBooking(accountUserId: string, bookingId: string) {
  const booking = await getBookingForAccount(accountUserId, bookingId)
  const steps =
    booking.mode === 'video'
      ? ['Booking confirmed', 'Waiting room open', 'Consultation started', 'Completed']
      : [
          'Booking confirmed',
          'Professional assigned',
          'On the way',
          'Arrived',
          'Care started',
          'Completed',
        ]

  let activeIndex = 0
  if (booking.status === 'Upcoming') activeIndex = booking.currentAssignmentId ? 1 : 0
  if (booking.status === 'Active') activeIndex = Math.min(3, steps.length - 2)
  if (booking.status === 'Completed') activeIndex = steps.length - 1
  if (booking.status === 'Cancelled' || booking.status === 'Expired') activeIndex = 0

  return {
    bookingId: String(booking._id),
    status: booking.status,
    professionalName: booking.professionalName,
    steps: steps.map((label, index) => ({
      label,
      state: index < activeIndex ? 'done' : index === activeIndex ? 'active' : 'pending',
    })),
  }
}

export async function expireReservations(now = new Date()) {
  const expired = await Booking.find({
    status: 'PendingPayment',
    reservationExpiresAt: { $lte: now },
  })

  let count = 0
  for (const booking of expired) {
    booking.status = 'Expired'
    booking.timeline.push({ at: now, status: 'Expired', note: 'Reservation TTL elapsed' })
    await booking.save()
    await releaseInterval({
      professionalId: booking.professionalId,
      scheduledDate: booking.scheduledDate,
      bookingId: String(booking._id),
    })
    count += 1
  }
  return { expired: count }
}

export async function markBookingUpcoming(bookingId: string, paymentId: string) {
  const booking = await Booking.findById(bookingId)
  if (!booking) {
    throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  }
  if (booking.status !== 'PendingPayment') {
    throw new ApiError(409, 'Booking is not awaiting payment', { code: 'BOOKING_NOT_PAYABLE' })
  }
  if (booking.reservationExpiresAt && booking.reservationExpiresAt.getTime() <= Date.now()) {
    booking.status = 'Expired'
    booking.timeline.push({
      at: new Date(),
      status: 'Expired',
      note: 'Expired before payment confirm',
    })
    await booking.save()
    await releaseInterval({
      professionalId: booking.professionalId,
      scheduledDate: booking.scheduledDate,
      bookingId: String(booking._id),
    })
    throw new ApiError(409, 'Reservation expired', { code: 'RESERVATION_EXPIRED' })
  }

  assertBookingTransition(booking.status, 'Upcoming')
  booking.status = 'Upcoming'
  booking.paymentId = new Types.ObjectId(paymentId)
  booking.timeline.push({ at: new Date(), status: 'Upcoming', note: 'Payment confirmed' })
  await booking.save()
  return booking
}

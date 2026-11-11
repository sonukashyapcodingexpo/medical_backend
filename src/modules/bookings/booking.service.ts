import { Types } from 'mongoose'
import { env } from '../../config/env.js'
import { ApiError } from '../../utils/ApiError.js'
import { Professional } from '../catalog/professional.model.js'
import { assertAddressOwned, assertPatientOwned } from '../users/users.service.js'
import {
  Booking,
  type BookingDocument,
  type BookingKind,
  type BookingMode,
  type BookingStatus,
} from './booking.model.js'
import type { CreateBookingBody } from './booking.schemas.js'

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
    paymentId: doc.paymentId ? String(doc.paymentId) : undefined,
    reservationExpiresAt: doc.reservationExpiresAt?.toISOString(),
    cancelReason: doc.cancelReason ?? undefined,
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

async function resolvePricePaise(input: CreateBookingBody): Promise<{
  pricePaise: number
  professionalName?: string
}> {
  if (input.pricePaise != null) {
    let professionalName: string | undefined
    if (input.professionalId) {
      const pro = await Professional.findById(input.professionalId)
      professionalName = pro?.name
    }
    return { pricePaise: input.pricePaise, professionalName }
  }

  if (!input.professionalId) {
    throw new ApiError(400, 'pricePaise is required when professionalId is omitted', {
      code: 'VALIDATION_ERROR',
    })
  }

  const pro = await Professional.findOne({ _id: input.professionalId, active: true })
  if (!pro) {
    throw new ApiError(404, 'Professional not found', { code: 'PROFESSIONAL_NOT_FOUND' })
  }
  if (!pro.isAvailable) {
    throw new ApiError(409, 'Professional is not available', { code: 'SLOT_BLOCKED' })
  }

  const feeKey = modeFeeKey(input.mode)
  const fee = feeKey ? pro.fees?.[feeKey] : undefined
  if (!fee?.amountPaise) {
    throw new ApiError(400, 'No fee configured for this mode', { code: 'VALIDATION_ERROR' })
  }
  return { pricePaise: fee.amountPaise, professionalName: pro.name }
}

export async function createBookingHold(accountUserId: string, input: CreateBookingBody) {
  const patient = await assertPatientOwned(accountUserId, input.patientProfileId)
  let addressLine: string | undefined
  if (input.addressId) {
    const address = await assertAddressOwned(accountUserId, input.addressId)
    addressLine = [address.line1, address.city, address.pincode].filter(Boolean).join(', ')
  }

  if (input.scheduledSlotEnd <= input.scheduledSlotStart) {
    throw new ApiError(400, 'scheduledSlotEnd must be after scheduledSlotStart', {
      code: 'VALIDATION_ERROR',
    })
  }

  const { pricePaise, professionalName } = await resolvePricePaise(input)
  const slotKey = buildSlotKey(input)
  const reservationExpiresAt = new Date(
    Date.now() + env.BOOKING_RESERVATION_TTL_MINUTES * 60 * 1000,
  )

  try {
    const booking = await Booking.create({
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
  return serializeBooking(booking)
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

  booking.status = 'Cancelled'
  booking.cancelReason = reason
  booking.timeline.push({ at: new Date(), status: 'Cancelled', note: reason })
  await booking.save()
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
    throw new ApiError(409, 'Reservation expired', { code: 'RESERVATION_EXPIRED' })
  }

  booking.status = 'Upcoming'
  booking.paymentId = new Types.ObjectId(paymentId)
  booking.timeline.push({ at: new Date(), status: 'Upcoming', note: 'Payment confirmed' })
  await booking.save()
  return booking
}

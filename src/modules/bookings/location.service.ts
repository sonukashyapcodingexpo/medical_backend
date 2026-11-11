import { env } from '../../config/env.js'
import { ApiError } from '../../utils/ApiError.js'
import { Professional } from '../catalog/professional.model.js'
import { ProfessionalAccount } from '../professionals/professionalAccount.model.js'
import { Booking } from './booking.model.js'
import { BookingLocation } from './bookingLocation.model.js'

function serialize(doc: InstanceType<typeof BookingLocation>) {
  return {
    bookingId: String(doc.bookingId),
    professionalId: doc.professionalId,
    lat: doc.lat,
    lng: doc.lng,
    accuracyMeters: doc.accuracyMeters ?? undefined,
    recordedAt: doc.recordedAt.toISOString(),
    source: doc.source,
    // Never include phone numbers.
  }
}

async function assertAssignedProfessional(userId: string, bookingProfessionalId?: string) {
  if (!bookingProfessionalId) {
    throw new ApiError(409, 'Booking has no assigned professional', { code: 'NO_PROFESSIONAL' })
  }
  const linked = await ProfessionalAccount.findOne({
    accountUserId: userId,
    publicProfessionalId: bookingProfessionalId,
  })
  if (linked) return
  const pro = await Professional.findOne({ _id: bookingProfessionalId, accountUserId: userId })
  if (pro) return
  throw new ApiError(403, 'Only the assigned professional may post location', {
    code: 'LOCATION_FORBIDDEN',
  })
}

async function assertCanReadLocation(userId: string, role: string, booking: InstanceType<typeof Booking>) {
  if (role === 'admin') return
  if (String(booking.accountUserId) === userId) return
  await assertAssignedProfessional(userId, booking.professionalId ?? undefined)
}

export async function postBookingLocation(input: {
  userId: string
  bookingId: string
  lat: number
  lng: number
  accuracyMeters?: number
  recordedAt?: string
}) {
  if (input.lat < -90 || input.lat > 90 || input.lng < -180 || input.lng > 180) {
    throw new ApiError(400, 'Invalid coordinates', { code: 'VALIDATION_ERROR' })
  }

  const booking = await Booking.findById(input.bookingId)
  if (!booking) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  if (!['Upcoming', 'Active'].includes(booking.status)) {
    throw new ApiError(409, 'Location updates not allowed for this booking status', {
      code: 'LOCATION_NOT_ALLOWED',
    })
  }
  await assertAssignedProfessional(input.userId, booking.professionalId ?? undefined)

  const created = await BookingLocation.create({
    bookingId: booking._id,
    accountUserId: booking.accountUserId,
    professionalId: booking.professionalId!,
    lat: input.lat,
    lng: input.lng,
    accuracyMeters: input.accuracyMeters,
    recordedAt: input.recordedAt ? new Date(input.recordedAt) : new Date(),
    source: 'professional_app',
  })
  return serialize(created)
}

export async function getLatestBookingLocation(input: {
  userId: string
  role: string
  bookingId: string
}) {
  const booking = await Booking.findById(input.bookingId)
  if (!booking) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  await assertCanReadLocation(input.userId, input.role, booking)

  const latest = await BookingLocation.findOne({ bookingId: booking._id }).sort({ recordedAt: -1 })
  if (!latest) {
    throw new ApiError(404, 'No location yet', { code: 'LOCATION_NOT_FOUND' })
  }
  return serialize(latest)
}

export async function getBookingLocationHistory(input: {
  userId: string
  role: string
  bookingId: string
}) {
  const booking = await Booking.findById(input.bookingId)
  if (!booking) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  await assertCanReadLocation(input.userId, input.role, booking)

  const rows = await BookingLocation.find({ bookingId: booking._id })
    .sort({ recordedAt: -1 })
    .limit(env.LOCATION_HISTORY_LIMIT)
  return rows.map(serialize)
}

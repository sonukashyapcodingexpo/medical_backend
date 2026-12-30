import { env } from '../../config/env.js'
import { ApiError } from '../../utils/ApiError.js'
import { Assignment } from '../assignment/assignment.model.js'
import { Professional } from '../catalog/professional.model.js'
import { ProfessionalAccount } from '../professionals/professionalAccount.model.js'
import { Booking, type BookingDocument } from './booking.model.js'
import { BookingLocation, type BookingLocationDocument } from './bookingLocation.model.js'

type Visit = Pick<BookingDocument, '_id' | 'accountUserId' | 'professionalId' | 'currentAssignmentId' | 'status'>
type Reader = { userId: string; role: string; bookingId: string }
const historyLimit = Math.min(env.LOCATION_HISTORY_LIMIT, 200)

function serialize(doc: BookingLocationDocument) {
  return {
    bookingId: String(doc.bookingId),
    professionalId: doc.professionalId,
    lat: doc.lat,
    lng: doc.lng,
    accuracyMeters: doc.accuracyMeters ?? undefined,
    recordedAt: doc.recordedAt.toISOString(),
    source: doc.source,
  }
}

async function loadVisit(id: string): Promise<Visit> {
  const booking = await Booking.findById(id)
    .select('accountUserId professionalId currentAssignmentId status')
    .lean()
  if (!booking) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  return booking
}

function isLive(booking: Visit) {
  return booking.status === 'Upcoming' || booking.status === 'Active'
}

function requireLive(booking: Visit) {
  if (!isLive(booking)) {
    throw new ApiError(409, 'Location sharing has ended for this booking', {
      code: 'LOCATION_NOT_ALLOWED',
    })
  }
}

async function canShare(booking: Visit) {
  if (!isLive(booking) || !booking.professionalId) return false
  // Direct bookings can have a linked professional without an assignment record.
  if (!booking.currentAssignmentId) return true
  return Boolean(await Assignment.exists({
    _id: booking.currentAssignmentId,
    bookingId: booking._id,
    professionalId: booking.professionalId,
    status: { $in: ['accepted', 'assigned'] },
  }))
}

async function assertAssignedProfessional(userId: string, professionalId?: string | null) {
  if (professionalId) {
    const account = await ProfessionalAccount.findOne({ accountUserId: userId })
      .select('publicProfessionalId operationalState').lean()
    if (account) {
      if (account.operationalState === 'active' && account.publicProfessionalId === professionalId) return
    } else if (await Professional.exists({ _id: professionalId, accountUserId: userId, active: true })) {
      return
    }
  }
  throw new ApiError(403, 'Only the assigned professional may share location', {
    code: 'LOCATION_FORBIDDEN',
  })
}

async function readVisit(input: Reader) {
  const booking = await loadVisit(input.bookingId)
  if (input.role !== 'admin' && String(booking.accountUserId) !== input.userId) {
    await assertAssignedProfessional(input.userId, booking.professionalId)
  }
  return booking
}

export async function postBookingLocation(input: {
  userId: string
  bookingId: string
  assignmentId?: string
  lat: number
  lng: number
  accuracyMeters?: number
  recordedAt?: string
}) {
  if (input.lat < -90 || input.lat > 90 || input.lng < -180 || input.lng > 180) {
    throw new ApiError(400, 'Invalid coordinates', { code: 'VALIDATION_ERROR' })
  }

  const booking = await loadVisit(input.bookingId)
  requireLive(booking)
  await assertAssignedProfessional(input.userId, booking.professionalId)
  if ((input.assignmentId && input.assignmentId !== String(booking.currentAssignmentId)) ||
      !(await canShare(booking))) {
    throw new ApiError(409, 'This assignment is no longer live', { code: 'ASSIGNMENT_CHANGED' })
  }

  // A device with a fast clock must not push the route cursor into the future.
  const now = Date.now()
  const created = await BookingLocation.create({
    bookingId: booking._id,
    accountUserId: booking.accountUserId,
    professionalId: booking.professionalId!,
    assignmentId: booking.currentAssignmentId,
    lat: input.lat,
    lng: input.lng,
    accuracyMeters: input.accuracyMeters,
    recordedAt: new Date(input.recordedAt ? Math.min(Date.parse(input.recordedAt), now) : now),
    source: 'professional_app',
  })
  return serialize(created)
}

async function readPoints(booking: Visit, limit: number, after?: string) {
  // Never replay an earlier assignment, even if the same professional returns.
  const rows = await BookingLocation.find({
    bookingId: booking._id,
    professionalId: booking.professionalId,
    assignmentId: booking.currentAssignmentId ?? null,
    ...(after ? { recordedAt: { $gt: new Date(after) } } : {}),
  }).sort({ recordedAt: -1 }).limit(limit).lean()
  return rows.map(serialize)
}

export async function getLatestBookingLocation(input: Reader) {
  const booking = await readVisit(input)
  requireLive(booking)
  const [latest] = await canShare(booking) ? await readPoints(booking, 1) : []
  if (!latest) throw new ApiError(404, 'No location yet', { code: 'LOCATION_NOT_FOUND' })
  return latest
}

export async function getBookingLocationHistory(input: Reader) {
  const booking = await readVisit(input)
  requireLive(booking)
  return await canShare(booking) ? readPoints(booking, historyLimit) : []
}

export async function getLiveTracking(input: Reader & {
  after?: string
  assignmentId?: string
  checkOnly?: 'true'
}) {
  const booking = await readVisit(input)
  const assignmentId = booking.currentAssignmentId?.toString()
  const sharingAllowed = await canShare(booking)
  const after = assignmentId === input.assignmentId ? input.after : undefined
  const rows = sharingAllowed && !input.checkOnly ? await readPoints(booking, historyLimit, after) : []
  return {
    status: booking.status,
    professionalId: booking.professionalId ?? null,
    assignmentId: assignmentId ?? null,
    sharingAllowed,
    limit: historyLimit,
    points: rows.map(({ lat, lng, accuracyMeters, recordedAt }) => ({
      lat, lng, accuracyMeters, recordedAt,
    })),
  }
}

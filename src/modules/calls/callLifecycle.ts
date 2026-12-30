import { EventEmitter } from 'node:events'
import type { FilterQuery } from 'mongoose'
import type { BookingDocument } from '../bookings/booking.model.js'
import { CallSession, type CallSessionDocument } from './callSession.model.js'

const closed = new EventEmitter()

// Only the operator script can create these two linked, zero-price appointments.
// Public booking and checkout requests never accept the demo marker.
export function isLiveCallDemo(booking: BookingDocument) {
  return Boolean(
    booking.callDemoExpiresAt && booking.callDemoExpiresAt.getTime() > Date.now() &&
    booking.pricePaise === 0 && !booking.paymentId && booking.currentAssignmentId &&
    booking.professionalId?.startsWith('call-demo-') &&
    booking.slotKey === `call-demo:${booking.professionalId}:${booking.accountUserId}:${booking.mode}`,
  )
}

// Preserve the no-rejoin rule for deliberate hangups and historical ended calls.
export async function hasEndedCall(booking: BookingDocument) {
  if (booking.mode !== 'video' && booking.mode !== 'on_call') return false
  if (isLiveCallDemo(booking)) return false
  return Boolean(await CallSession.exists({
    bookingId: booking._id, status: 'ended', endReason: { $ne: 'booking_changed' },
  }))
}

// A replacement must never receive credentials for the previous consultation.
export function bookingContext(booking: BookingDocument) {
  return JSON.stringify([
    booking.professionalId, booking.currentAssignmentId, booking.mode,
    booking.scheduledDate, booking.scheduledSlotStart, booking.scheduledSlotEnd,
  ])
}

export async function closeCall(
  filter: FilterQuery<CallSessionDocument>,
  endReason: 'hangup' | 'booking_changed' = 'booking_changed',
) {
  const session = await CallSession.findOneAndUpdate(
    { ...filter, status: 'active' },
    { $set: { status: 'ended', endedAt: new Date(), endReason } },
  ).select('_id').lean()
  if (session) closed.emit(String(session._id))
}

// Called after a committed booking change. Do not close a replacement session
// that may already have been opened concurrently.
export async function syncBookingCall(booking: BookingDocument) {
  if (booking.mode !== 'video' && booking.mode !== 'on_call') return
  const live = booking.status === 'Upcoming' || booking.status === 'Active'
  await closeCall({
    bookingId: booking._id,
    ...(live && { bookingContext: { $ne: bookingContext(booking) } }),
  })
}

// End a pending status request as soon as the room closes on this server.
// The timeout also lets clients recheck MongoDB across API instances.
export function watchCallEnd(sessionId: string) {
  let release!: (ended: boolean) => void
  const result = new Promise<boolean>((resolve) => { release = resolve })
  const finish = () => release(true)
  const timer = setTimeout(() => release(false), 4000)
  closed.once(sessionId, finish)
  function dispose() {
    clearTimeout(timer)
    closed.off(sessionId, finish)
    release(false)
  }
  return { result, dispose }
}

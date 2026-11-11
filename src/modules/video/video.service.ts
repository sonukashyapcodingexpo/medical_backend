import { randomBytes } from 'node:crypto'
import { ApiError } from '../../utils/ApiError.js'
import { Booking } from '../bookings/booking.model.js'

/** Phase 3 stub — real SFU tokens come later. */
export async function createVideoJoinToken(accountUserId: string, bookingId: string) {
  const booking = await Booking.findOne({ _id: bookingId, accountUserId })
  if (!booking) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  if (booking.mode !== 'video') {
    throw new ApiError(400, 'Booking is not a video consultation', { code: 'NOT_VIDEO_BOOKING' })
  }
  if (!['Upcoming', 'Active'].includes(booking.status)) {
    throw new ApiError(409, 'Video session not available for this booking status', {
      code: 'VIDEO_NOT_AVAILABLE',
    })
  }

  const token = randomBytes(24).toString('base64url')
  return {
    bookingId: String(booking._id),
    token,
    expiresInSeconds: 900,
    provider: 'stub',
    roomName: `hh-video-${bookingId}`,
  }
}

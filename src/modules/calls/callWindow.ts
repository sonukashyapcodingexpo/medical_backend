import { ApiError } from '../../utils/ApiError.js'

// Booking slots are stored as local India times. Allow setup shortly before
// the slot and a grace period for a delayed consultation.
export function assertCallWindow(
  scheduledDate: string,
  startTime: string,
  endTime: string,
  now = Date.now(),
): void {
  const start = Date.parse(`${scheduledDate}T${startTime}:00+05:30`)
  const end = Date.parse(`${scheduledDate}T${endTime}:00+05:30`)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new ApiError(409, 'Call schedule is invalid', { code: 'CALL_NOT_AVAILABLE' })
  }
  if (now < start - 10 * 60_000 || now > end + 30 * 60_000) {
    throw new ApiError(409, 'Call is available from 10 minutes before until 30 minutes after the booked slot', {
      code: 'CALL_OUTSIDE_WINDOW',
    })
  }
}

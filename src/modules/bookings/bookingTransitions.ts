import { ApiError } from '../../utils/ApiError.js'
import type { BookingStatus } from './booking.model.js'

/** Single authoritative booking status transition table (patient, pro, admin). */
export const BOOKING_TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  Draft: ['PendingPayment', 'Cancelled'],
  PendingPayment: ['Upcoming', 'Cancelled', 'Expired'],
  Upcoming: ['Active', 'Completed', 'Cancelled'],
  Active: ['Completed', 'Cancelled'],
  Completed: [],
  Cancelled: [],
  Expired: [],
}

export const TERMINAL_BOOKING_STATUSES: readonly BookingStatus[] = [
  'Completed',
  'Cancelled',
  'Expired',
]

export function isTerminalBookingStatus(status: BookingStatus): boolean {
  return TERMINAL_BOOKING_STATUSES.includes(status)
}

export function allowedNextBookingStatuses(from: BookingStatus): BookingStatus[] {
  return [...(BOOKING_TRANSITIONS[from] ?? [])]
}

export function canTransitionBooking(from: BookingStatus, to: BookingStatus): boolean {
  return (BOOKING_TRANSITIONS[from] ?? []).includes(to)
}

export function assertBookingTransition(from: BookingStatus, to: BookingStatus): void {
  if (from === to) {
    throw new ApiError(409, `Booking is already ${from}`, {
      code: 'INVALID_STATUS_TRANSITION',
    })
  }
  if (!canTransitionBooking(from, to)) {
    throw new ApiError(
      409,
      `Cannot transition booking from ${from} to ${to}`,
      { code: 'INVALID_STATUS_TRANSITION' },
    )
  }
}

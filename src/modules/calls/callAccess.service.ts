import { ApiError } from '../../utils/ApiError.js'
import { Booking, type BookingDocument } from '../bookings/booking.model.js'
import { ProfessionalAccount } from '../professionals/professionalAccount.model.js'

export async function loadBookingForCall(bookingId: string): Promise<BookingDocument> {
  const booking = await Booking.findById(bookingId)
  if (!booking) {
    throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  }
  return booking
}

/** Patient owner, assigned professional, or admin may join. Never requires phone numbers. */
export async function assertCanJoinCall(input: {
  userId: string
  role: string
  booking: BookingDocument
}): Promise<void> {
  if (input.role === 'admin') return

  if (String(input.booking.accountUserId) === input.userId) return

  if (input.booking.professionalId) {
    const account = await ProfessionalAccount.findOne({
      accountUserId: input.userId,
      publicProfessionalId: input.booking.professionalId,
      operationalState: 'active',
    })
    if (account) return

    // Also allow if catalog professional is linked directly on User role professional
    // via Professional.accountUserId
    const { Professional } = await import('../catalog/professional.model.js')
    const pro = await Professional.findOne({
      _id: input.booking.professionalId,
      accountUserId: input.userId,
      active: true,
    })
    if (pro) return
  }

  throw new ApiError(403, 'Not allowed to join this call', { code: 'CALL_FORBIDDEN' })
}

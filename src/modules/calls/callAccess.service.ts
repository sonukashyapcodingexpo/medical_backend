import { ApiError } from '../../utils/ApiError.js'
import { Booking, type BookingDocument } from '../bookings/booking.model.js'
import { ProfessionalAccount } from '../professionals/professionalAccount.model.js'
import { Assignment } from '../assignment/assignment.model.js'

export async function loadBookingForCall(bookingId: string): Promise<BookingDocument> {
  const booking = await Booking.findById(bookingId)
  if (!booking) {
    throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  }
  return booking
}

/** Only the patient owner or the assigned professional may join. */
export async function assertCanJoinCall(input: {
  userId: string
  role: string
  booking: BookingDocument
}): Promise<void> {
  if (String(input.booking.accountUserId) === input.userId) return

  if (input.booking.professionalId) {
    if (input.booking.currentAssignmentId) {
      const assignment = await Assignment.findOne({
        _id: input.booking.currentAssignmentId,
        bookingId: input.booking._id,
        status: { $in: ['accepted', 'assigned'] },
      })
      if (!assignment || assignment.professionalId !== input.booking.professionalId) {
        throw new ApiError(403, 'Not assigned to this call', { code: 'CALL_FORBIDDEN' })
      }
    }
    const account = await ProfessionalAccount.findOne({
      accountUserId: input.userId,
    })
    if (account) {
      if (account.publicProfessionalId === input.booking.professionalId && account.operationalState === 'active') return
      throw new ApiError(403, 'Professional account cannot join this call', { code: 'CALL_FORBIDDEN' })
    }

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

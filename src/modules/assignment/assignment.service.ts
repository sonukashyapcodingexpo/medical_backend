import { ApiError } from '../../utils/ApiError.js'
import { Booking } from '../bookings/booking.model.js'
import { serializeBooking } from '../bookings/booking.service.js'
import { Professional } from '../catalog/professional.model.js'
import { ProfessionalAccount } from '../professionals/professionalAccount.model.js'
import { Assignment } from './assignment.model.js'

const assignmentModel = () =>
  (process.env.ASSIGNMENT_MODEL as 'acceptance' | 'platform' | undefined) ?? 'platform'

function serializeAssignment(doc: InstanceType<typeof Assignment>) {
  return {
    id: String(doc._id),
    bookingId: String(doc.bookingId),
    professionalId: doc.professionalId ?? undefined,
    status: doc.status,
    model: doc.model,
    matchCriteria: doc.matchCriteria,
    requestedAt: doc.requestedAt?.toISOString?.(),
    respondsBy: doc.respondsBy?.toISOString?.(),
    decidedAt: doc.decidedAt?.toISOString?.(),
    decidedBy: doc.decidedBy ? String(doc.decidedBy) : undefined,
    reason: doc.reason ?? undefined,
    previousAssignmentId: doc.previousAssignmentId
      ? String(doc.previousAssignmentId)
      : undefined,
    history: doc.history,
  }
}

export async function assignProfessional(input: {
  bookingId: string
  professionalId: string
  adminUserId: string
  reassign?: boolean
}) {
  const booking = await Booking.findById(input.bookingId)
  if (!booking) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  if (!['Upcoming', 'Active', 'PendingPayment'].includes(booking.status)) {
    throw new ApiError(409, 'Booking cannot be assigned in its current status', {
      code: 'BOOKING_NOT_ASSIGNABLE',
    })
  }

  const professional = await Professional.findOne({ _id: input.professionalId, active: true })
  if (!professional) {
    throw new ApiError(404, 'Professional not found', { code: 'PROFESSIONAL_NOT_FOUND' })
  }

  if (input.reassign && booking.currentAssignmentId) {
    await Assignment.findByIdAndUpdate(booking.currentAssignmentId, {
      $set: { status: 'reassigned', decidedAt: new Date(), decidedBy: input.adminUserId },
      $push: {
        history: {
          status: 'reassigned',
          at: new Date(),
          byUserId: input.adminUserId,
          note: 'Reassigned by admin',
        },
      },
    })
  }

  const model = assignmentModel()
  const status = model === 'acceptance' ? 'requested' : 'assigned'
  const assignment = await Assignment.create({
    bookingId: booking._id,
    professionalId: input.professionalId,
    status,
    model,
    matchCriteria: {
      kind: booking.kind,
      mode: booking.mode,
      specialty: professional.specialty,
    },
    requestedAt: new Date(),
    previousAssignmentId: input.reassign ? booking.currentAssignmentId : undefined,
    history: [
      {
        status,
        at: new Date(),
        byUserId: input.adminUserId,
        note: input.reassign ? 'Admin reassign' : 'Admin assign',
      },
    ],
  })

  booking.currentAssignmentId = assignment._id
  booking.professionalId = input.professionalId
  booking.professionalName = professional.name
  booking.timeline.push({
    at: new Date(),
    status: booking.status,
    note: `Assigned to ${professional.name}`,
  })
  await booking.save()

  return {
    assignment: serializeAssignment(assignment),
    booking: serializeBooking(booking),
  }
}

export async function getBookingAssignment(accountUserId: string, bookingId: string, isAdmin = false) {
  const booking = await Booking.findOne(
    isAdmin ? { _id: bookingId } : { _id: bookingId, accountUserId },
  )
  if (!booking) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  if (!booking.currentAssignmentId) {
    return null
  }
  const assignment = await Assignment.findById(booking.currentAssignmentId)
  if (!assignment) return null
  let professionalAccountUserId: string | undefined
  if (assignment.professionalId) {
    const [portalAcc, pro] = await Promise.all([
      ProfessionalAccount.findOne({ publicProfessionalId: assignment.professionalId }).select('accountUserId'),
      Professional.findById(assignment.professionalId).select('accountUserId'),
    ])
    const uid = portalAcc?.accountUserId ?? pro?.accountUserId
    if (uid) professionalAccountUserId = String(uid)
  }
  return {
    ...serializeAssignment(assignment),
    ...(professionalAccountUserId ? { professionalAccountUserId } : {}),
  }
}

export async function listProfessionalAssignments(professionalId: string) {
  const rows = await Assignment.find({
    professionalId,
    status: { $in: ['requested', 'assigned', 'accepted'] },
  }).sort({ createdAt: -1 })

  const bookingIds = rows.map((r) => r.bookingId).filter(Boolean)
  const bookings = await Booking.find({ _id: { $in: bookingIds } })
  const byId = new Map(bookings.map((b) => [String(b._id), b]))

  return rows.map((row) => {
    const base = serializeAssignment(row)
    const booking = byId.get(String(row.bookingId))
    if (!booking) return base
    return {
      ...base,
      patientDisplayName: booking.patientName,
      serviceType: booking.serviceTitle,
      scheduledDate: booking.scheduledDate,
      startTime: booking.scheduledSlotStart,
      endTime: booking.scheduledSlotEnd,
      feeAmountPaise: booking.pricePaise ?? 0,
      bookingStatus: booking.status,
      serviceMode: booking.mode,
      booking: {
        id: String(booking._id),
        status: booking.status,
        mode: booking.mode,
        serviceTitle: booking.serviceTitle,
        scheduledDate: booking.scheduledDate,
        startTime: booking.scheduledSlotStart,
        endTime: booking.scheduledSlotEnd,
        feeAmountPaise: booking.pricePaise ?? 0,
        patientDisplayName: booking.patientName,
        addressLine: booking.addressLine,
      },
    }
  })
}

export async function getAssignmentForProfessional(assignmentId: string, professionalId: string) {
  const assignment = await Assignment.findById(assignmentId)
  if (!assignment || assignment.professionalId !== professionalId) {
    throw new ApiError(404, 'Assignment not found', { code: 'ASSIGNMENT_NOT_FOUND' })
  }
  const booking = await Booking.findById(assignment.bookingId)
  return {
    ...serializeAssignment(assignment),
    patientDisplayName: booking?.patientName,
    serviceType: booking?.serviceTitle,
    scheduledDate: booking?.scheduledDate,
    startTime: booking?.scheduledSlotStart,
    endTime: booking?.scheduledSlotEnd,
    feeAmountPaise: booking?.pricePaise ?? 0,
    serviceMode: booking?.mode,
    booking: booking
      ? {
          id: String(booking._id),
          mode: booking.mode,
          status: booking.status,
          serviceTitle: booking.serviceTitle,
          scheduledDate: booking.scheduledDate,
          startTime: booking.scheduledSlotStart,
          endTime: booking.scheduledSlotEnd,
          feeAmountPaise: booking.pricePaise ?? 0,
          patientDisplayName: booking.patientName,
          addressLine: booking.addressLine,
        }
      : null,
  }
}

export async function acceptAssignment(assignmentId: string, professionalId: string) {
  const assignment = await Assignment.findById(assignmentId)
  if (!assignment || assignment.professionalId !== professionalId) {
    throw new ApiError(404, 'Assignment not found', { code: 'ASSIGNMENT_NOT_FOUND' })
  }
  if (assignment.status !== 'requested') {
    throw new ApiError(409, 'Assignment is not awaiting acceptance', {
      code: 'ASSIGNMENT_NOT_ACCEPTABLE',
    })
  }
  assignment.status = 'accepted'
  assignment.decidedAt = new Date()
  assignment.history.push({ status: 'accepted', at: new Date(), note: 'Accepted by professional' })
  await assignment.save()
  return serializeAssignment(assignment)
}

export async function rejectAssignment(
  assignmentId: string,
  professionalId: string,
  reason?: string,
) {
  const assignment = await Assignment.findById(assignmentId)
  if (!assignment || assignment.professionalId !== professionalId) {
    throw new ApiError(404, 'Assignment not found', { code: 'ASSIGNMENT_NOT_FOUND' })
  }
  if (!['requested', 'assigned'].includes(assignment.status)) {
    throw new ApiError(409, 'Assignment cannot be rejected', { code: 'ASSIGNMENT_NOT_REJECTABLE' })
  }
  assignment.status = 'rejected_by_pro'
  assignment.reason = reason
  assignment.decidedAt = new Date()
  assignment.history.push({
    status: 'rejected_by_pro',
    at: new Date(),
    note: reason ?? 'Rejected by professional',
  })
  await assignment.save()
  return serializeAssignment(assignment)
}

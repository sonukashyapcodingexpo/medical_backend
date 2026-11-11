import { ApiError } from '../../utils/ApiError.js'
import { writeAudit } from '../admin/auditLog.model.js'
import { Booking } from '../bookings/booking.model.js'
import { Professional } from '../catalog/professional.model.js'
import { Review } from './review.model.js'

function serialize(doc: InstanceType<typeof Review>) {
  return {
    id: String(doc._id),
    bookingId: String(doc.bookingId),
    accountUserId: String(doc.accountUserId),
    professionalId: doc.professionalId,
    rating: doc.rating,
    comment: doc.comment ?? undefined,
    moderationStatus: doc.moderationStatus,
    reportedAt: doc.reportedAt?.toISOString?.(),
    createdAt: doc.createdAt?.toISOString?.(),
  }
}

async function recomputeProfessionalRating(professionalId: string) {
  const published = await Review.find({ professionalId, moderationStatus: 'published' })
  const count = published.length
  const rating =
    count === 0
      ? 0
      : Math.round((published.reduce((sum, r) => sum + r.rating, 0) / count) * 10) / 10
  await Professional.findByIdAndUpdate(professionalId, {
    $set: { rating, reviewCount: count },
  })
}

export async function createReview(
  accountUserId: string,
  bookingId: string,
  input: { rating: number; comment?: string },
) {
  const booking = await Booking.findOne({ _id: bookingId, accountUserId })
  if (!booking) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
  if (booking.status !== 'Completed') {
    throw new ApiError(409, 'Only completed bookings can be reviewed', {
      code: 'REVIEW_INELIGIBLE',
    })
  }
  if (!booking.professionalId) {
    throw new ApiError(409, 'Booking has no professional to review', { code: 'REVIEW_INELIGIBLE' })
  }

  try {
    const created = await Review.create({
      bookingId,
      accountUserId,
      professionalId: booking.professionalId,
      rating: input.rating,
      comment: input.comment,
      moderationStatus: 'pending',
    })
    return serialize(created)
  } catch (error) {
    const code =
      typeof error === 'object' && error && 'code' in error
        ? (error as { code?: number }).code
        : undefined
    if (code === 11000) {
      throw new ApiError(409, 'Review already exists for this booking', {
        code: 'REVIEW_DUPLICATE',
      })
    }
    throw error
  }
}

export async function listAdminReviews(status?: string) {
  const filter: Record<string, unknown> = {}
  if (status) filter.moderationStatus = status
  const rows = await Review.find(filter).sort({ createdAt: -1 }).limit(200)
  return rows.map(serialize)
}

export async function listPublishedReviews(professionalId: string) {
  const rows = await Review.find({
    professionalId,
    moderationStatus: 'published',
  }).sort({ createdAt: -1 })
  return rows.map((r) => ({
    id: String(r._id),
    professionalId: r.professionalId,
    rating: r.rating,
    comment: r.comment ?? undefined,
    createdAt: r.createdAt?.toISOString?.(),
  }))
}

export async function moderateReview(
  adminUserId: string,
  reviewId: string,
  moderationStatus: 'published' | 'hidden' | 'rejected',
  meta: { requestId?: string; ip?: string },
) {
  const review = await Review.findById(reviewId)
  if (!review) throw new ApiError(404, 'Review not found', { code: 'REVIEW_NOT_FOUND' })
  const before = review.moderationStatus
  review.moderationStatus = moderationStatus
  await review.save()
  await recomputeProfessionalRating(review.professionalId)
  await writeAudit({
    actorUserId: adminUserId,
    actorRole: 'admin',
    action: 'review.moderate',
    entityType: 'Review',
    entityId: String(review._id),
    before: { moderationStatus: before },
    after: { moderationStatus },
    requestId: meta.requestId,
    ip: meta.ip,
  })
  return serialize(review)
}

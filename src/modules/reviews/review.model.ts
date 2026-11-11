import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const REVIEW_MODERATION = ['pending', 'published', 'hidden', 'rejected'] as const

const reviewSchema = new Schema(
  {
    bookingId: {
      type: Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
      unique: true,
      index: true,
    },
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    professionalId: { type: String, required: true, index: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, maxlength: 2000 },
    moderationStatus: {
      type: String,
      enum: REVIEW_MODERATION,
      required: true,
      default: 'pending',
      index: true,
    },
    reportedAt: { type: Date },
  },
  { timestamps: true },
)

reviewSchema.index({ professionalId: 1, moderationStatus: 1, createdAt: -1 })

export type ReviewDocument = InferSchemaType<typeof reviewSchema> & {
  _id: Types.ObjectId
  createdAt?: Date
}

export const Review = model('Review', reviewSchema)

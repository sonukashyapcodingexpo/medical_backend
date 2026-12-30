import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const bookingLocationSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    professionalId: { type: String, required: true, index: true },
    assignmentId: { type: Schema.Types.ObjectId, ref: 'Assignment' },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    accuracyMeters: { type: Number },
    recordedAt: { type: Date, required: true, default: Date.now, index: true },
    source: { type: String, enum: ['professional_app'], default: 'professional_app' },
  },
  { timestamps: true },
)

// Seek straight to the newest points for this assignment, including on reconnect.
bookingLocationSchema.index({ bookingId: 1, professionalId: 1, assignmentId: 1, recordedAt: -1 })

export type BookingLocationDocument = InferSchemaType<typeof bookingLocationSchema> & {
  _id: Types.ObjectId
}

export const BookingLocation = model('BookingLocation', bookingLocationSchema)

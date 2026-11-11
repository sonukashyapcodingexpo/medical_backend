import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const bookingLocationSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    professionalId: { type: String, required: true, index: true },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    accuracyMeters: { type: Number },
    recordedAt: { type: Date, required: true, default: Date.now, index: true },
    source: { type: String, enum: ['professional_app'], default: 'professional_app' },
  },
  { timestamps: true },
)

bookingLocationSchema.index({ bookingId: 1, recordedAt: -1 })

export type BookingLocationDocument = InferSchemaType<typeof bookingLocationSchema> & {
  _id: Types.ObjectId
}

export const BookingLocation = model('BookingLocation', bookingLocationSchema)

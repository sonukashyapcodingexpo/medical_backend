import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const PAYOUT_STATUSES = ['pending', 'processing', 'paid', 'failed'] as const
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number]

const payoutSchema = new Schema(
  {
    professionalAccountId: {
      type: Schema.Types.ObjectId,
      ref: 'ProfessionalAccount',
      required: true,
      index: true,
    },
    professionalId: { type: String, ref: 'Professional', required: true, index: true },
    bookingIds: [{ type: Schema.Types.ObjectId, ref: 'Booking' }],
    invoiceIds: [{ type: Schema.Types.ObjectId, ref: 'Invoice' }],
    grossPaise: { type: Number, required: true },
    commissionPaise: { type: Number, required: true },
    amountPaise: { type: Number, required: true },
    currency: { type: String, required: true, default: 'INR' },
    status: {
      type: String,
      enum: PAYOUT_STATUSES,
      required: true,
      default: 'pending',
      index: true,
    },
    reference: { type: String },
    note: { type: String },
    settledAt: { type: Date },
    settledByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
)

payoutSchema.index({ professionalId: 1, status: 1, createdAt: -1 })

export type PayoutDocument = InferSchemaType<typeof payoutSchema> & {
  _id: Types.ObjectId
}

export const Payout = model('Payout', payoutSchema)

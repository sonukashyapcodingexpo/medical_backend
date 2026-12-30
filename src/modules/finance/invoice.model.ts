import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const invoiceSchema = new Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true, unique: true },
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    targetType: { type: String, enum: ['booking', 'equipment_order'], required: true },
    targetId: { type: String, required: true, index: true },
    professionalId: { type: String, ref: 'Professional', index: true },
    grossPaise: { type: Number, required: true },
    commissionPercent: { type: Number, required: true },
    commissionPaise: { type: Number, required: true },
    netProfessionalPaise: { type: Number, required: true },
    refundedPaise: { type: Number, default: 0 },
    currency: { type: String, required: true, default: 'INR' },
    status: {
      type: String,
      enum: ['issued', 'partially_refunded', 'refunded'],
      default: 'issued',
      index: true,
    },
    issuedAt: { type: Date, required: true, default: Date.now, index: true },
  },
  { timestamps: true },
)

invoiceSchema.index({ accountUserId: 1, issuedAt: -1, _id: -1 })

export type InvoiceDocument = InferSchemaType<typeof invoiceSchema> & {
  _id: Types.ObjectId
}

export const Invoice = model('Invoice', invoiceSchema)

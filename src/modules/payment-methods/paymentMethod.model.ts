import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const paymentMethodSchema = new Schema(
  {
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: ['upi', 'card'], required: true },
    label: { type: String, required: true, trim: true },
    /** UPI VPA — stored as provided (user-visible identifier, not a card PAN). */
    upiId: { type: String, trim: true },
    /** Card last 4 only — never store full PAN. */
    last4: { type: String, trim: true, maxlength: 4 },
    brand: { type: String, trim: true },
    isDefault: { type: Boolean, default: false },
    deletedAt: { type: Date },
  },
  { timestamps: true },
)

export type PaymentMethodDocument = InferSchemaType<typeof paymentMethodSchema> & {
  _id: Types.ObjectId
}

export const PaymentMethod = model('PaymentMethod', paymentMethodSchema)

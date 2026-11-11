import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const PAYMENT_STATUSES = ['created', 'paid', 'failed', 'refunded'] as const
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]

const statusHistorySchema = new Schema(
  {
    status: { type: String, enum: PAYMENT_STATUSES, required: true },
    at: { type: Date, required: true },
    note: { type: String },
  },
  { _id: false },
)

const paymentSchema = new Schema(
  {
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    targetType: {
      type: String,
      enum: ['booking', 'equipment_order'],
      required: true,
      index: true,
    },
    targetId: { type: String, required: true, index: true },
    amountPaise: { type: Number, required: true },
    currency: { type: String, required: true, default: 'INR' },
    provider: {
      type: String,
      enum: ['mock', 'phonepe', 'razorpay', 'stripe'],
      required: true,
      default: 'mock',
    },
    clientPayload: { type: Schema.Types.Mixed },
    status: {
      type: String,
      enum: PAYMENT_STATUSES,
      required: true,
      default: 'created',
      index: true,
    },
    providerOrderId: { type: String, index: true },
    providerPaymentId: { type: String, index: true },
    providerEventId: { type: String, unique: true, sparse: true },
    idempotencyKey: { type: String },
    statusHistory: [statusHistorySchema],
    raw: { type: Schema.Types.Mixed },
  },
  { timestamps: true },
)

paymentSchema.index({ accountUserId: 1, createdAt: -1 })
paymentSchema.index(
  { idempotencyKey: 1, accountUserId: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
)

export type PaymentDocument = InferSchemaType<typeof paymentSchema> & {
  _id: Types.ObjectId
}

export const Payment = model('Payment', paymentSchema)

import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const REFUND_STATUSES = [
  'requested',
  'authorized',
  'processing',
  'succeeded',
  'failed',
  'cancelled',
] as const

const historySchema = new Schema(
  {
    status: { type: String, enum: REFUND_STATUSES, required: true },
    at: { type: Date, required: true },
    note: { type: String },
  },
  { _id: false },
)

const refundSchema = new Schema(
  {
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true, index: true },
    targetType: { type: String, enum: ['booking', 'equipment_order'], required: true },
    targetId: { type: String, required: true },
    amountPaise: { type: Number, required: true },
    reason: { type: String, required: true },
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorizedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    providerRefundId: { type: String },
    status: {
      type: String,
      enum: REFUND_STATUSES,
      required: true,
      default: 'requested',
      index: true,
    },
    statusHistory: [historySchema],
    failureReason: { type: String },
    idempotencyKey: { type: String },
  },
  { timestamps: true },
)

refundSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
)

export type RefundDocument = InferSchemaType<typeof refundSchema> & {
  _id: Types.ObjectId
}

export const Refund = model('Refund', refundSchema)

import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const DELIVERY_STATUSES = ['queued', 'sent', 'failed', 'skipped'] as const

const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    channel: { type: String, enum: ['in_app', 'email', 'sms', 'push'], required: true },
    templateKey: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    data: { type: Schema.Types.Mixed },
    readAt: { type: Date },
    deliveryStatus: {
      type: String,
      enum: DELIVERY_STATUSES,
      required: true,
      default: 'queued',
      index: true,
    },
    provider: { type: String },
    externalMessageId: { type: String },
    dedupeKey: { type: String },
    nextAttemptAt: { type: Date },
    attempts: { type: Number, default: 0 },
    lastError: { type: String },
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking' },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment' },
  },
  { timestamps: true },
)

notificationSchema.index({ userId: 1, createdAt: -1 })
notificationSchema.index({ deliveryStatus: 1, nextAttemptAt: 1, createdAt: 1 })
notificationSchema.index(
  { dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: 'string' } },
  },
)

export type NotificationDocument = InferSchemaType<typeof notificationSchema> & {
  _id: Types.ObjectId
  createdAt?: Date
}

export const Notification = model('Notification', notificationSchema)

const preferenceSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    channels: {
      in_app: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      sms: { type: Boolean, default: false },
      push: { type: Boolean, default: true },
    },
    mutedTemplateKeys: [{ type: String }],
  },
  { timestamps: true },
)

export const NotificationPreference = model('NotificationPreference', preferenceSchema)

import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const CALL_TYPES = ['video', 'audio'] as const
export type CallType = (typeof CALL_TYPES)[number]

export const CALL_STATUSES = ['active', 'ended'] as const
export type CallStatus = (typeof CALL_STATUSES)[number]

const callSessionSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking', required: true },
    callType: { type: String, enum: CALL_TYPES, required: true },
    provider: { type: String, enum: ['stub', 'agora'], required: true, default: 'stub' },
    status: { type: String, enum: CALL_STATUSES, required: true, default: 'active', index: true },
    channel: { type: String, required: true, index: true },
    bookingContext: String,
    endReason: { type: String, enum: ['hangup', 'booking_changed'] },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    startedAt: { type: Date, required: true, default: Date.now },
    endedAt: { type: Date },
  },
  { timestamps: true },
)

callSessionSchema.index({ bookingId: 1, status: 1 })

// At most ONE active session per booking — prevents concurrent duplicate sessions.
callSessionSchema.index(
  { bookingId: 1 },
  {
    name: 'uniq_active_call_per_booking',
    unique: true,
    partialFilterExpression: { status: 'active' },
  },
)

export type CallSessionDocument = InferSchemaType<typeof callSessionSchema> & {
  _id: Types.ObjectId
}

export const CallSession = model('CallSession', callSessionSchema)

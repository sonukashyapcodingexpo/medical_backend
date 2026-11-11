import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const CALL_TYPES = ['video', 'audio'] as const
export type CallType = (typeof CALL_TYPES)[number]

const callSessionSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
    callType: { type: String, enum: CALL_TYPES, required: true },
    provider: { type: String, enum: ['stub', 'agora'], required: true, default: 'stub' },
    channel: { type: String, required: true, index: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    startedAt: { type: Date, required: true, default: Date.now },
    endedAt: { type: Date },
  },
  { timestamps: true },
)

export type CallSessionDocument = InferSchemaType<typeof callSessionSchema> & {
  _id: Types.ObjectId
}

export const CallSession = model('CallSession', callSessionSchema)

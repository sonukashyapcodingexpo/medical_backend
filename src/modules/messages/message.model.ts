import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const threadSchema = new Schema(
  {
    participantIds: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking' },
    subject: { type: String, trim: true, maxlength: 200 },
    lastMessageAt: { type: Date, default: Date.now },
    lastPreview: { type: String, default: '' },
  },
  { timestamps: true },
)

threadSchema.index({ participantIds: 1, lastMessageAt: -1 })

const messageSchema = new Schema(
  {
    threadId: { type: Schema.Types.ObjectId, ref: 'MessageThread', required: true, index: true },
    senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 4000 },
    readBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true },
)

export type MessageThreadDocument = InferSchemaType<typeof threadSchema> & {
  _id: Types.ObjectId
}
export type MessageDocument = InferSchemaType<typeof messageSchema> & { _id: Types.ObjectId }

export const MessageThread = model('MessageThread', threadSchema)
export const Message = model('Message', messageSchema)

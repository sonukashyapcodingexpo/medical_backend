import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const supportTicketSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subject: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, trim: true, maxlength: 4000 },
    status: { type: String, enum: ['open', 'closed'], default: 'open' },
  },
  { timestamps: true },
)

export type SupportTicketDocument = InferSchemaType<typeof supportTicketSchema> & {
  _id: Types.ObjectId
}

export const SupportTicket = model('SupportTicket', supportTicketSchema)

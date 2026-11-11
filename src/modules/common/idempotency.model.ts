import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const idempotencySchema = new Schema(
  {
    key: { type: String, required: true },
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    route: { type: String, required: true },
    requestHash: { type: String, required: true },
    statusCode: { type: Number, required: true },
    responseBody: { type: Schema.Types.Mixed, required: true },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true },
)

idempotencySchema.index({ accountUserId: 1, route: 1, key: 1 }, { unique: true })

export type IdempotencyDocument = InferSchemaType<typeof idempotencySchema> & {
  _id: Types.ObjectId
}

export const IdempotencyRecord = model('IdempotencyRecord', idempotencySchema)

import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const refreshTokenSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true, index: true },
    userAgent: { type: String },
    ip: { type: String },
    revokedAt: { type: Date },
  },
  { timestamps: true },
)

refreshTokenSchema.index({ userId: 1, revokedAt: 1 })

export type RefreshTokenDocument = InferSchemaType<typeof refreshTokenSchema> & {
  _id: Types.ObjectId
}

export const RefreshToken = model('RefreshToken', refreshTokenSchema)

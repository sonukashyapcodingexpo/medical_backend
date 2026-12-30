import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const USER_ROLES = ['patient', 'professional', 'admin'] as const
export type UserRole = (typeof USER_ROLES)[number]

const userSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    phone: { type: String, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: USER_ROLES,
      required: true,
      default: 'patient',
      index: true,
    },
    city: { type: String, trim: true },
    emailVerifiedAt: { type: Date },
    callDemoExpiresAt: { type: Date, immutable: true },
    phoneVerifiedAt: { type: Date },
    passwordResetTokenHash: { type: String, select: false },
    passwordResetExpiresAt: { type: Date, select: false },
    deletedAt: { type: Date },
  },
  { timestamps: true },
)

export type UserDocument = InferSchemaType<typeof userSchema> & {
  _id: Types.ObjectId
}

export const User = model('User', userSchema)

import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const appSettingsSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: 'default' },
    supportEmail: { type: String, trim: true, default: 'support@healthhome.care' },
    emergencyPhone: { type: String, trim: true, default: '' },
    visitLengthMinutes: { type: Number, default: 15 },
    areas: { type: [String], default: [] },
    bookingHoursNote: { type: String, default: '' },
  },
  { timestamps: true },
)

export type AppSettingsDocument = InferSchemaType<typeof appSettingsSchema> & {
  _id: Types.ObjectId
}

export const AppSettings = model('AppSettings', appSettingsSchema)

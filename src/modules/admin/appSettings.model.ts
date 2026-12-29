import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const appSettingsSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: 'default' },
    supportEmail: { type: String, trim: true, default: 'support@healthhome.care' },
    emergencyPhone: { type: String, trim: true, default: '' },
    visitLengthMinutes: { type: Number, default: 15 },
    areas: { type: [String], default: [] },
    bookingHoursNote: { type: String, default: '' },
    platformCommissionPercent: { type: Number, min: 0, max: 100, default: 15 },
    credentialExpiryWarningDays: { type: Number, min: 1, max: 180, default: 30 },
    cancelFullRefundHours: { type: Number, min: 0, default: 24 },
    cancelPartialRefundHours: { type: Number, min: 0, default: 6 },
    cancelPartialRefundPercent: { type: Number, min: 0, max: 100, default: 50 },
    rescheduleCutoffHours: { type: Number, min: 0, default: 6 },
    maxReschedulesPerBooking: { type: Number, min: 0, default: 2 },
    supplierLegalName: { type: String, trim: true, default: 'HealthHome Cares' },
    supplierGstin: { type: String, trim: true, default: '' },
    supplierAddress: { type: String, trim: true, default: '' },
    supplierState: { type: String, trim: true, default: 'Delhi' },
    supplierStateCode: { type: String, trim: true, default: '07' },
    defaultGstPercent: { type: Number, min: 0, max: 28, default: 18 },
  },
  { timestamps: true },
)

export type AppSettingsDocument = InferSchemaType<typeof appSettingsSchema> & {
  _id: Types.ObjectId
}

export const AppSettings = model('AppSettings', appSettingsSchema)

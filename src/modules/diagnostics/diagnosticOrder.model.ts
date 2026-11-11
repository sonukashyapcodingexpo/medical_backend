import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const SAMPLE_STATUSES = [
  'scheduled',
  'collected',
  'in_lab',
  'reported',
  'cancelled',
] as const

const diagnosticOrderSchema = new Schema(
  {
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    patientProfileId: {
      type: Schema.Types.ObjectId,
      ref: 'PatientProfile',
      required: true,
      index: true,
    },
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking' },
    testName: { type: String, required: true },
    labPartner: { type: String },
    sampleStatus: {
      type: String,
      enum: SAMPLE_STATUSES,
      required: true,
      default: 'scheduled',
      index: true,
    },
    reportStorageKey: { type: String },
    reportAvailableAt: { type: Date },
    scheduledDate: { type: String },
    scheduledSlot: { type: String },
  },
  { timestamps: true },
)

export type DiagnosticOrderDocument = InferSchemaType<typeof diagnosticOrderSchema> & {
  _id: Types.ObjectId
  createdAt?: Date
}

export const DiagnosticOrder = model('DiagnosticOrder', diagnosticOrderSchema)

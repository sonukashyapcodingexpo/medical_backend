import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const medicationSchema = new Schema(
  {
    name: { type: String, required: true },
    dosage: { type: String },
    frequency: { type: String },
    duration: { type: String },
    instructions: { type: String },
  },
  { _id: false },
)

const prescriptionSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking' },
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    patientProfileId: {
      type: Schema.Types.ObjectId,
      ref: 'PatientProfile',
      required: true,
      index: true,
    },
    professionalId: { type: String, required: true },
    medications: { type: [medicationSchema], required: true },
    documentId: { type: String },
    voidedAt: { type: Date },
  },
  { timestamps: true },
)

export type PrescriptionDocument = InferSchemaType<typeof prescriptionSchema> & {
  _id: Types.ObjectId
  createdAt?: Date
  updatedAt?: Date
}

export const Prescription = model('Prescription', prescriptionSchema)

import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const MEDICAL_RECORD_TYPES = [
  'history',
  'allergy',
  'condition',
  'note',
  'document',
  'other',
] as const

const medicalRecordSchema = new Schema(
  {
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    patientProfileId: {
      type: Schema.Types.ObjectId,
      ref: 'PatientProfile',
      required: true,
      index: true,
    },
    type: { type: String, enum: MEDICAL_RECORD_TYPES, required: true },
    title: { type: String, required: true },
    body: { type: String },
    structured: { type: Schema.Types.Mixed },
    documentIds: [{ type: String }],
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByRole: { type: String, required: true },
    revisedFromId: { type: Schema.Types.ObjectId, ref: 'MedicalRecord' },
    deletedAt: { type: Date },
  },
  { timestamps: true },
)

medicalRecordSchema.index({ patientProfileId: 1, type: 1, createdAt: -1 })

export type MedicalRecordDocument = InferSchemaType<typeof medicalRecordSchema> & {
  _id: Types.ObjectId
  createdAt?: Date
  updatedAt?: Date
}

export const MedicalRecord = model('MedicalRecord', medicalRecordSchema)

const accessLogSchema = new Schema(
  {
    recordId: { type: Schema.Types.ObjectId, ref: 'MedicalRecord', required: true, index: true },
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    patientProfileId: { type: Schema.Types.ObjectId, ref: 'PatientProfile', required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actorRole: { type: String, required: true },
    action: { type: String, enum: ['read', 'create', 'revise'], required: true },
    requestId: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

export const MedicalRecordAccessLog = model('MedicalRecordAccessLog', accessLogSchema)

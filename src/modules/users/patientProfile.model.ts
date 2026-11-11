import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const patientProfileSchema = new Schema(
  {
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true },
    relation: { type: String, trim: true },
    age: { type: Number },
    gender: { type: String },
    notes: { type: String },
    isDefault: { type: Boolean, default: false },
    isAccountHolder: { type: Boolean, default: false },
    dateOfBirth: { type: Date },
    deletedAt: { type: Date },
  },
  { timestamps: true },
)

patientProfileSchema.index({ accountUserId: 1, deletedAt: 1 })

export type PatientProfileDocument = InferSchemaType<typeof patientProfileSchema> & {
  _id: Types.ObjectId
}

export const PatientProfile = model('PatientProfile', patientProfileSchema)

import { Schema, model, type InferSchemaType } from 'mongoose'
import { DOCTOR_MODES, PRICE_STATUSES } from './catalog.types.js'

const dayWindowSchema = new Schema(
  {
    day: { type: String, required: true },
    from: { type: String, required: true },
    to: { type: String, required: true },
    isAvailable: { type: Boolean, default: true },
  },
  { _id: false },
)

const feeSchema = new Schema(
  {
    amountPaise: { type: Number, required: true },
    priceStatus: { type: String, enum: PRICE_STATUSES, required: true, default: 'demo' },
  },
  { _id: false },
)

const professionalSchema = new Schema(
  {
    _id: { type: String, required: true },
    role: {
      type: String,
      enum: ['doctor', 'nurse', 'physiotherapist'],
      required: true,
      default: 'doctor',
      index: true,
    },
    name: { type: String, required: true },
    specialty: { type: String, required: true, index: true },
    qualifications: [{ type: String }],
    experienceLabel: { type: String },
    distanceKm: { type: Number },
    etaLabel: { type: String },
    imageUrl: { type: String },
    rating: { type: Number, required: true, default: 0 },
    reviewCount: { type: Number, required: true, default: 0 },
    isAvailable: { type: Boolean, required: true, default: true, index: true },
    consultationMinutes: { type: Number, required: true, default: 15 },
    clinicAddress: { type: String },
    homeVisitAreas: [{ type: String }],
    availability: [dayWindowSchema],
    modes: [{ type: String, enum: DOCTOR_MODES }],
    fees: {
      on_call: feeSchema,
      video: feeSchema,
      home_visit: feeSchema,
      clinic_visit: feeSchema,
    },
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    applicationId: { type: String },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
)

professionalSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    const out = ret as Record<string, unknown>
    out.id = out._id
    delete out._id
    delete out.__v
    return out
  },
})

export type ProfessionalDocument = InferSchemaType<typeof professionalSchema> & {
  _id: string
}

export const Professional = model('Professional', professionalSchema)

import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const OPERATIONAL_STATES = [
  'active',
  'reverification_required',
  'credentials_expired',
  'temporarily_restricted',
  'suspended',
  'approval_revoked',
] as const
export type OperationalState = (typeof OPERATIONAL_STATES)[number]

const professionalAccountSchema = new Schema(
  {
    accountUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: 'ProfessionalApplication',
      required: true,
    },
    publicProfessionalId: { type: String, ref: 'Professional' },
    operationalState: {
      type: String,
      enum: OPERATIONAL_STATES,
      required: true,
      default: 'active',
      index: true,
    },
    services: [{ type: String }],
    simulatedEarningsPaise: { type: Number, default: 0 },
    simulatedAvailablePaise: { type: Number, default: 0 },
    availability: [
      {
        dayOfWeek: { type: Number, min: 0, max: 6 },
        startTime: { type: String },
        endTime: { type: String },
        isAvailable: { type: Boolean, default: true },
      },
    ],
  },
  { timestamps: true },
)

export type ProfessionalAccountDocument = InferSchemaType<typeof professionalAccountSchema> & {
  _id: Types.ObjectId
}

export const ProfessionalAccount = model('ProfessionalAccount', professionalAccountSchema)

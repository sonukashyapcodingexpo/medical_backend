import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const APPLICATION_STATUSES = [
  'draft',
  'submitted',
  'under_review',
  'more_info_required',
  'approved',
  'rejected',
] as const
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number]

export const JOIN_ROLES = ['doctor', 'nurse', 'physiotherapist'] as const
export type JoinRole = (typeof JOIN_ROLES)[number]

const moreInfoSchema = new Schema(
  {
    at: { type: Date, required: true },
    byUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    message: { type: String, required: true },
  },
  { _id: false },
)

const applicationSchema = new Schema(
  {
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    role: { type: String, enum: JOIN_ROLES, required: true },
    status: {
      type: String,
      enum: APPLICATION_STATUSES,
      required: true,
      default: 'draft',
      index: true,
    },
    steps: { type: Schema.Types.Mixed, default: {} },
    moreInfoRequests: [moreInfoSchema],
    reviewedAt: { type: Date },
    reviewedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    rejectionReason: { type: String },
    professionalPublicId: { type: String },
  },
  { timestamps: true },
)

applicationSchema.index({ accountUserId: 1, role: 1 })

export type ProfessionalApplicationDocument = InferSchemaType<typeof applicationSchema> & {
  _id: Types.ObjectId
  createdAt?: Date
  updatedAt?: Date
}

export const ProfessionalApplication = model('ProfessionalApplication', applicationSchema)

const documentSchema = new Schema(
  {
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: 'ProfessionalApplication',
      required: true,
      index: true,
    },
    key: { type: String, required: true },
    storageKey: { type: String, required: true },
    mimeType: { type: String, required: true },
    originalBytes: { type: Number, required: true },
    storedBytes: { type: Number, required: true },
    verificationStatus: {
      type: String,
      enum: ['pending', 'verified', 'rejected'],
      default: 'pending',
    },
    expiresAt: { type: Date, index: true },
  },
  { timestamps: true },
)

export const ProfessionalDocument = model('ProfessionalDocument', documentSchema)

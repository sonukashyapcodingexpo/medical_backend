import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const FAMILY_PERMISSIONS = [
  'book',
  'view_bookings',
  'view_records',
  'view_prescriptions',
  'view_reports',
  'manage_profile',
] as const
export type FamilyPermission = (typeof FAMILY_PERMISSIONS)[number]

const familyAccessGrantSchema = new Schema(
  {
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subjectProfileId: {
      type: Schema.Types.ObjectId,
      ref: 'PatientProfile',
      required: true,
      index: true,
    },
    granteeUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    permissions: [{ type: String, enum: FAMILY_PERMISSIONS }],
    consentVersion: { type: String, required: true, default: 'v1' },
    consentedAt: { type: Date, required: true, default: Date.now },
    revokedAt: { type: Date },
    grantedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
)

familyAccessGrantSchema.index({ subjectProfileId: 1, revokedAt: 1 })
familyAccessGrantSchema.index({ accountUserId: 1 })

export type FamilyAccessGrantDocument = InferSchemaType<typeof familyAccessGrantSchema> & {
  _id: Types.ObjectId
}

export const FamilyAccessGrant = model('FamilyAccessGrant', familyAccessGrantSchema)

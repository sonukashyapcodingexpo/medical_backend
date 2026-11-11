import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const ASSIGNMENT_STATUSES = [
  'unassigned',
  'requested',
  'accepted',
  'assigned',
  'rejected_by_pro',
  'expired',
  'reassigned',
  'cancelled',
] as const
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number]

const historySchema = new Schema(
  {
    status: { type: String, enum: ASSIGNMENT_STATUSES, required: true },
    at: { type: Date, required: true },
    byUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    note: { type: String },
  },
  { _id: false },
)

const assignmentSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
    professionalId: { type: String, ref: 'Professional', index: true },
    status: {
      type: String,
      enum: ASSIGNMENT_STATUSES,
      required: true,
      default: 'unassigned',
      index: true,
    },
    model: { type: String, enum: ['acceptance', 'platform'], required: true, default: 'platform' },
    matchCriteria: { type: Schema.Types.Mixed },
    requestedAt: { type: Date },
    respondsBy: { type: Date },
    decidedAt: { type: Date },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reason: { type: String },
    previousAssignmentId: { type: Schema.Types.ObjectId, ref: 'Assignment' },
    history: [historySchema],
  },
  { timestamps: true },
)

assignmentSchema.index({ bookingId: 1, createdAt: -1 })
assignmentSchema.index({ professionalId: 1, status: 1 })
assignmentSchema.index({ status: 1, respondsBy: 1 })

export type AssignmentDocument = InferSchemaType<typeof assignmentSchema> & {
  _id: Types.ObjectId
}

export const Assignment = model('Assignment', assignmentSchema)

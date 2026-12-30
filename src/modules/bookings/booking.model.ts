import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const BOOKING_STATUSES = [
  'Draft',
  'PendingPayment',
  'Upcoming',
  'Active',
  'Completed',
  'Cancelled',
  'Expired',
] as const
export type BookingStatus = (typeof BOOKING_STATUSES)[number]

export const BOOKING_KINDS = [
  'nursing',
  'doctor_home',
  'video_consult',
  'clinic_visit',
  'on_call',
  'physiotherapy',
  'diagnostics',
  'caregiver',
] as const
export type BookingKind = (typeof BOOKING_KINDS)[number]

export const BOOKING_MODES = ['home', 'video', 'clinic', 'on_call', 'lab', 'delivery'] as const
export type BookingMode = (typeof BOOKING_MODES)[number]

const timelineSchema = new Schema(
  {
    at: { type: Date, required: true },
    status: { type: String, required: true },
    note: { type: String },
  },
  { _id: false },
)

const bookingSchema = new Schema(
  {
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    patientProfileId: { type: Schema.Types.ObjectId, ref: 'PatientProfile', required: true },
    kind: { type: String, enum: BOOKING_KINDS, required: true, index: true },
    status: {
      type: String,
      enum: BOOKING_STATUSES,
      required: true,
      default: 'PendingPayment',
      index: true,
    },
    addressId: { type: Schema.Types.ObjectId, ref: 'Address' },
    professionalId: { type: String, ref: 'Professional' },
    serviceTitle: { type: String, required: true },
    professionalName: { type: String },
    patientName: { type: String, required: true },
    pricePaise: { type: Number, required: true },
    currency: { type: String, required: true, default: 'INR' },
    scheduledDate: { type: String, required: true },
    scheduledSlotStart: { type: String, required: true },
    scheduledSlotEnd: { type: String, required: true },
    slotKey: { type: String, required: true },
    mode: { type: String, enum: BOOKING_MODES, required: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment' },
    callDemoExpiresAt: { type: Date, immutable: true },
    reservationExpiresAt: { type: Date },
    cancelReason: { type: String },
    refundEligiblePaise: { type: Number },
    refundPolicyNote: { type: String },
    rescheduleCount: { type: Number, default: 0 },
    timeline: [timelineSchema],
    currentAssignmentId: { type: Schema.Types.ObjectId, ref: 'Assignment' },
    addressLine: { type: String },
    serviceArea: { type: String },
  },
  { timestamps: true },
)

bookingSchema.index({ accountUserId: 1, status: 1, scheduledDate: -1 })
bookingSchema.index({ professionalId: 1, currentAssignmentId: 1, mode: 1, status: 1 })
bookingSchema.index({ status: 1, reservationExpiresAt: 1 })
bookingSchema.index({ patientProfileId: 1, scheduledDate: -1 })
bookingSchema.index(
  { slotKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['PendingPayment', 'Upcoming', 'Active'] },
    },
  },
)

export type BookingDocument = InferSchemaType<typeof bookingSchema> & {
  _id: Types.ObjectId
}

export const Booking = model('Booking', bookingSchema)

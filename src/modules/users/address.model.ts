import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const addressSchema = new Schema(
  {
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    label: { type: String, enum: ['Home', 'Work', 'Other'], default: 'Home' },
    recipientName: { type: String, required: true },
    phone: { type: String },
    line1: { type: String, required: true },
    line2: { type: String },
    city: { type: String, required: true },
    state: { type: String, default: 'Delhi' },
    pincode: { type: String, required: true },
    area: { type: String },
    isDefault: { type: Boolean, default: false },
    deletedAt: { type: Date },
  },
  { timestamps: true },
)

export type AddressDocument = InferSchemaType<typeof addressSchema> & {
  _id: Types.ObjectId
}

export const Address = model('Address', addressSchema)

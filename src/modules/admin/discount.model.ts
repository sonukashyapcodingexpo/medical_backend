import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

export const DISCOUNT_TYPES = ['percent', 'flat_paise'] as const

const discountSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    label: { type: String, required: true, trim: true },
    type: { type: String, enum: DISCOUNT_TYPES, required: true },
    value: { type: Number, required: true },
    active: { type: Boolean, default: true },
    startsAt: { type: Date },
    endsAt: { type: Date },
    deletedAt: { type: Date },
  },
  { timestamps: true },
)

export type DiscountDocument = InferSchemaType<typeof discountSchema> & {
  _id: Types.ObjectId
}

export const Discount = model('Discount', discountSchema)

import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const cartLineSchema = new Schema(
  {
    lineId: { type: String, required: true },
    productId: { type: String, required: true },
    mode: { type: String, enum: ['buy', 'rent'], required: true },
    durationId: { type: String },
    addonIds: [{ type: String }],
    qty: { type: Number, required: true, min: 1 },
  },
  { _id: false },
)

const cartSchema = new Schema(
  {
    accountUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    lines: { type: [cartLineSchema], default: [] },
  },
  { timestamps: true },
)

export type CartDocument = InferSchemaType<typeof cartSchema> & {
  _id: Types.ObjectId
}

export const Cart = model('Cart', cartSchema)

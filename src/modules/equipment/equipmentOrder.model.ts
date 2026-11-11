import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const lineSchema = new Schema(
  {
    lineId: { type: String, required: true },
    productId: { type: String, required: true },
    name: { type: String, required: true },
    mode: { type: String, enum: ['buy', 'rent'], required: true },
    durationId: { type: String },
    addonIds: [{ type: String }],
    qty: { type: Number, required: true },
    unitPricePaise: { type: Number, required: true },
    addonPaise: { type: Number, required: true, default: 0 },
    depositPaise: { type: Number, required: true, default: 0 },
    lineTotalPaise: { type: Number, required: true },
  },
  { _id: false },
)

const statusHistorySchema = new Schema(
  {
    status: { type: String, required: true },
    at: { type: Date, required: true },
    note: { type: String },
  },
  { _id: false },
)

const equipmentOrderSchema = new Schema(
  {
    accountUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    addressId: { type: Schema.Types.ObjectId, ref: 'Address' },
    addressSnapshot: { type: Schema.Types.Mixed },
    lines: { type: [lineSchema], required: true },
    merchandisePaise: { type: Number, required: true },
    depositPaise: { type: Number, required: true, default: 0 },
    payablePaise: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    paymentStatus: {
      type: String,
      enum: ['unpaid', 'paid', 'failed', 'cancelled'],
      default: 'unpaid',
      index: true,
    },
    fulfillmentStatus: {
      type: String,
      enum: ['scheduled', 'packed', 'out_for_delivery', 'delivered', 'cancelled'],
      default: 'scheduled',
      index: true,
    },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment' },
    statusHistory: [statusHistorySchema],
  },
  { timestamps: true },
)

export type EquipmentOrderDocument = InferSchemaType<typeof equipmentOrderSchema> & {
  _id: Types.ObjectId
  createdAt?: Date
  updatedAt?: Date
}

export function serializeEquipmentOrder(doc: EquipmentOrderDocument) {
  return {
    id: String(doc._id),
    accountUserId: String(doc.accountUserId),
    addressId: doc.addressId ? String(doc.addressId) : undefined,
    addressSnapshot: doc.addressSnapshot,
    lines: doc.lines,
    merchandisePaise: doc.merchandisePaise,
    depositPaise: doc.depositPaise,
    payablePaise: doc.payablePaise,
    currency: doc.currency,
    paymentStatus: doc.paymentStatus,
    fulfillmentStatus: doc.fulfillmentStatus,
    paymentId: doc.paymentId ? String(doc.paymentId) : undefined,
    statusHistory: doc.statusHistory,
    createdAt: doc.createdAt?.toISOString?.(),
  }
}

export const EquipmentOrder = model('EquipmentOrder', equipmentOrderSchema)

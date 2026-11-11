import { Schema, model, type InferSchemaType } from 'mongoose'
import { PRICE_STATUSES, RENTAL_DURATION_IDS } from './catalog.types.js'

const addonSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    pricePaise: { type: Number, required: true },
    charge: { type: String, enum: ['once', 'per_unit'], required: true },
    modes: [{ type: String, enum: ['buy', 'rent'] }],
  },
  { _id: false },
)

const equipmentProductSchema = new Schema(
  {
    _id: { type: String, required: true },
    name: { type: String, required: true },
    subtitle: { type: String },
    description: { type: String },
    category: {
      type: String,
      enum: ['Mobility', 'Monitoring', 'Respiratory', 'Beds'],
      required: true,
      index: true,
    },
    imageUrl: { type: String },
    images: [{ type: String }],
    modes: [{ type: String, enum: ['buy', 'rent'] }],
    purchasePricePaise: { type: Number },
    mrpPaise: { type: Number },
    rentalRatesPaise: {
      type: Map,
      of: Number,
    },
    depositPerUnitPaise: { type: Number },
    defaultDurationId: { type: String, enum: RENTAL_DURATION_IDS },
    addons: [addonSchema],
    stock: { type: Number, required: true, default: 0 },
    maxQty: { type: Number, required: true, default: 1 },
    fulfillmentNote: { type: String },
    features: [{ type: String }],
    priceStatus: { type: String, enum: PRICE_STATUSES, required: true, default: 'demo' },
    published: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
)

equipmentProductSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    const out = ret as Record<string, unknown> & {
      rentalRatesPaise?: Map<string, number> | Record<string, number>
    }
    out.id = out._id
    if (out.rentalRatesPaise instanceof Map) {
      out.rentalRatesPaise = Object.fromEntries(out.rentalRatesPaise.entries())
    }
    delete out._id
    delete out.__v
    return out
  },
})

export type EquipmentProductDocument = InferSchemaType<typeof equipmentProductSchema> & {
  _id: string
}

export const EquipmentProduct = model('EquipmentProduct', equipmentProductSchema)

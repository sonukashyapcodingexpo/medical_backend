import { Schema, model, type InferSchemaType } from 'mongoose'
import { CATALOG_KINDS, PRICE_STATUSES } from './catalog.types.js'

const catalogItemSchema = new Schema(
  {
    _id: { type: String, required: true },
    kind: { type: String, enum: CATALOG_KINDS, required: true, index: true },
    slug: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    subtitle: { type: String },
    description: { type: String },
    category: { type: String },
    badge: { type: String },
    route: { type: String },
    pricePaise: { type: Number, required: true },
    priceUnit: { type: String, required: true, default: 'from' },
    priceStatus: { type: String, enum: PRICE_STATUSES, required: true, default: 'demo' },
    imageUrl: { type: String },
    rating: { type: Number },
    bookingsLabel: { type: String },
    popular: { type: Boolean, default: false },
    active: { type: Boolean, default: true, index: true },
    sort: { type: Number, required: true, default: 0 },
  },
  { timestamps: true },
)

catalogItemSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    const out = ret as Record<string, unknown>
    out.id = out._id
    delete out._id
    delete out.__v
    return out
  },
})

export type CatalogItemDocument = InferSchemaType<typeof catalogItemSchema> & {
  _id: string
}

export const CatalogItem = model('CatalogItem', catalogItemSchema)

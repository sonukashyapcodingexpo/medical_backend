import { Schema, model, type InferSchemaType } from 'mongoose'

const specialtySchema = new Schema(
  {
    _id: { type: String, required: true },
    name: { type: String, required: true, unique: true, trim: true },
    subtitle: { type: String, trim: true },
    active: { type: Boolean, default: true, index: true },
    sort: { type: Number, required: true, default: 0 },
    imageUrl: { type: String },
  },
  { timestamps: true },
)

specialtySchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    const out = ret as Record<string, unknown>
    out.id = out._id
    delete out._id
    delete out.__v
    return out
  },
})

export type SpecialtyDocument = InferSchemaType<typeof specialtySchema> & {
  _id: string
}

export const Specialty = model('Specialty', specialtySchema)

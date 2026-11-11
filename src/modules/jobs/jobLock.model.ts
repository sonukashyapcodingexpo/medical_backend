import { Schema, model, type InferSchemaType } from 'mongoose'

const jobLockSchema = new Schema(
  {
    jobName: { type: String, required: true, unique: true, index: true },
    ownerId: { type: String, required: true },
    lockedUntil: { type: Date, required: true, index: true },
    lastError: { type: String },
  },
  { timestamps: true },
)

export type JobLockDocument = InferSchemaType<typeof jobLockSchema> & {
  _id: Schema.Types.ObjectId
}

export const JobLock = model('JobLock', jobLockSchema)

import { Schema, model, type InferSchemaType } from 'mongoose'

const jobRunSchema = new Schema(
  {
    jobName: { type: String, required: true, index: true },
    payloadHash: { type: String, required: true },
    status: {
      type: String,
      enum: ['running', 'succeeded', 'failed', 'skipped'],
      required: true,
      index: true,
    },
    attempts: { type: Number, default: 1 },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date },
    lastError: { type: String },
  },
  { timestamps: true },
)

jobRunSchema.index({ jobName: 1, payloadHash: 1, createdAt: -1 })

export type JobRunDocument = InferSchemaType<typeof jobRunSchema> & {
  _id: Schema.Types.ObjectId
}

export const JobRun = model('JobRun', jobRunSchema)

import { Schema, model, type InferSchemaType, type Types } from 'mongoose'

const auditLogSchema = new Schema(
  {
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    actorRole: { type: String, required: true },
    action: { type: String, required: true, index: true },
    entityType: { type: String, required: true },
    entityId: { type: String, required: true, index: true },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    requestId: { type: String },
    ip: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

export type AuditLogDocument = InferSchemaType<typeof auditLogSchema> & {
  _id: Types.ObjectId
}

export const AuditLog = model('AuditLog', auditLogSchema)

export async function writeAudit(input: {
  actorUserId: string
  actorRole: string
  action: string
  entityType: string
  entityId: string
  before?: unknown
  after?: unknown
  requestId?: string
  ip?: string
}) {
  await AuditLog.create(input)
}

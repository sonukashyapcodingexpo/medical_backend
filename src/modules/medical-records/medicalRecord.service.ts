import { ApiError } from '../../utils/ApiError.js'
import { assertClinicalAccess } from '../users/familyAccess.service.js'
import { assertPatientOwned } from '../users/users.service.js'
import { MedicalRecord, MedicalRecordAccessLog } from './medicalRecord.model.js'

function serialize(doc: InstanceType<typeof MedicalRecord>) {
  return {
    id: String(doc._id),
    accountUserId: String(doc.accountUserId),
    patientProfileId: String(doc.patientProfileId),
    type: doc.type,
    title: doc.title,
    body: doc.body ?? undefined,
    structured: doc.structured,
    documentIds: doc.documentIds,
    createdByUserId: String(doc.createdByUserId),
    createdByRole: doc.createdByRole,
    revisedFromId: doc.revisedFromId ? String(doc.revisedFromId) : undefined,
    createdAt: doc.createdAt?.toISOString?.(),
    updatedAt: doc.updatedAt?.toISOString?.(),
  }
}

export async function listMedicalRecords(
  accountUserId: string,
  patientProfileId: string,
) {
  await assertPatientOwned(accountUserId, patientProfileId)
  await assertClinicalAccess(accountUserId, patientProfileId, 'view_records')

  const rows = await MedicalRecord.find({
    accountUserId,
    patientProfileId,
    deletedAt: null,
  }).sort({ createdAt: -1 })
  return rows.map(serialize)
}

export async function createMedicalRecord(
  accountUserId: string,
  role: string,
  input: {
    patientProfileId: string
    type: string
    title: string
    body?: string
    structured?: unknown
    documentIds?: string[]
  },
) {
  await assertPatientOwned(accountUserId, input.patientProfileId)
  // Creating clinical notes on non-holder profiles still requires manage or view_records ownership.
  await assertClinicalAccess(accountUserId, input.patientProfileId, 'view_records')

  const created = await MedicalRecord.create({
    accountUserId,
    patientProfileId: input.patientProfileId,
    type: input.type,
    title: input.title,
    body: input.body,
    structured: input.structured,
    documentIds: input.documentIds ?? [],
    createdByUserId: accountUserId,
    createdByRole: role,
  })

  await MedicalRecordAccessLog.create({
    recordId: created._id,
    accountUserId,
    patientProfileId: input.patientProfileId,
    actorUserId: accountUserId,
    actorRole: role,
    action: 'create',
  })

  return serialize(created)
}

export async function getMedicalRecord(
  accountUserId: string,
  role: string,
  recordId: string,
  requestId?: string,
) {
  const record = await MedicalRecord.findOne({
    _id: recordId,
    accountUserId,
    deletedAt: null,
  })
  if (!record) throw new ApiError(404, 'Medical record not found', { code: 'RECORD_NOT_FOUND' })

  await assertClinicalAccess(accountUserId, String(record.patientProfileId), 'view_records')

  await MedicalRecordAccessLog.create({
    recordId: record._id,
    accountUserId,
    patientProfileId: record.patientProfileId,
    actorUserId: accountUserId,
    actorRole: role,
    action: 'read',
    requestId,
  })

  return serialize(record)
}

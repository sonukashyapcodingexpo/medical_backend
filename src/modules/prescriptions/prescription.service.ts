import { ApiError } from '../../utils/ApiError.js'
import { assertClinicalAccess } from '../users/familyAccess.service.js'
import { assertPatientOwned } from '../users/users.service.js'
import { Prescription } from './prescription.model.js'

function serialize(doc: InstanceType<typeof Prescription>) {
  return {
    id: String(doc._id),
    bookingId: doc.bookingId ? String(doc.bookingId) : undefined,
    accountUserId: String(doc.accountUserId),
    patientProfileId: String(doc.patientProfileId),
    professionalId: doc.professionalId,
    medications: doc.medications,
    documentId: doc.documentId ?? undefined,
    voidedAt: doc.voidedAt?.toISOString?.(),
    createdAt: doc.createdAt?.toISOString?.(),
  }
}

export async function listPrescriptions(accountUserId: string, patientProfileId: string) {
  await assertPatientOwned(accountUserId, patientProfileId)
  await assertClinicalAccess(accountUserId, patientProfileId, 'view_prescriptions')
  const rows = await Prescription.find({
    accountUserId,
    patientProfileId,
    voidedAt: null,
  }).sort({ createdAt: -1 })
  return rows.map(serialize)
}

export async function createPrescription(
  accountUserId: string,
  input: {
    patientProfileId: string
    professionalId: string
    medications: Array<{
      name: string
      dosage?: string
      frequency?: string
      duration?: string
      instructions?: string
    }>
    bookingId?: string
    documentId?: string
  },
) {
  await assertPatientOwned(accountUserId, input.patientProfileId)
  if (!input.medications.length) {
    throw new ApiError(400, 'At least one medication is required', { code: 'VALIDATION_ERROR' })
  }

  const created = await Prescription.create({
    accountUserId,
    patientProfileId: input.patientProfileId,
    professionalId: input.professionalId,
    medications: input.medications,
    bookingId: input.bookingId,
    documentId: input.documentId,
  })
  return serialize(created)
}

import { ApiError } from '../../utils/ApiError.js'
import { assertClinicalAccess, canAccessClinical } from '../users/familyAccess.service.js'
import { assertPatientOwned } from '../users/users.service.js'
import { DiagnosticOrder } from './diagnosticOrder.model.js'

function serialize(doc: InstanceType<typeof DiagnosticOrder>) {
  return {
    id: String(doc._id),
    accountUserId: String(doc.accountUserId),
    patientProfileId: String(doc.patientProfileId),
    bookingId: doc.bookingId ? String(doc.bookingId) : undefined,
    testName: doc.testName,
    labPartner: doc.labPartner ?? undefined,
    sampleStatus: doc.sampleStatus,
    reportStorageKey: doc.reportStorageKey ?? undefined,
    reportAvailableAt: doc.reportAvailableAt?.toISOString?.(),
    scheduledDate: doc.scheduledDate ?? undefined,
    scheduledSlot: doc.scheduledSlot ?? undefined,
    createdAt: doc.createdAt?.toISOString?.(),
  }
}

export async function listDiagnosticOrders(accountUserId: string, patientProfileId?: string) {
  const filter: Record<string, unknown> = { accountUserId }
  if (patientProfileId) {
    await assertPatientOwned(accountUserId, patientProfileId)
    await assertClinicalAccess(accountUserId, patientProfileId, 'view_reports')
    filter.patientProfileId = patientProfileId
  }
  const rows = await DiagnosticOrder.find(filter).sort({ createdAt: -1 })
  const out = []
  for (const row of rows) {
    const ok = await canAccessClinical(
      accountUserId,
      String(row.patientProfileId),
      'view_reports',
    )
    if (ok) out.push(serialize(row))
  }
  return out
}

export async function createDiagnosticOrder(
  accountUserId: string,
  input: {
    patientProfileId: string
    testName: string
    labPartner?: string
    bookingId?: string
    scheduledDate?: string
    scheduledSlot?: string
  },
) {
  await assertPatientOwned(accountUserId, input.patientProfileId)
  const created = await DiagnosticOrder.create({
    accountUserId,
    ...input,
    sampleStatus: 'scheduled',
  })
  return serialize(created)
}

export async function attachReport(
  accountUserId: string,
  orderId: string,
  input: { reportStorageKey: string },
) {
  const order = await DiagnosticOrder.findOne({ _id: orderId, accountUserId })
  if (!order) throw new ApiError(404, 'Diagnostic order not found', { code: 'DIAGNOSTIC_NOT_FOUND' })

  order.reportStorageKey = input.reportStorageKey
  order.reportAvailableAt = new Date()
  order.sampleStatus = 'reported'
  await order.save()
  return serialize(order)
}

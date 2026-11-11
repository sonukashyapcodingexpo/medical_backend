import { ApiError } from '../../utils/ApiError.js'
import { PatientProfile } from './patientProfile.model.js'
import {
  FamilyAccessGrant,
  FAMILY_PERMISSIONS,
  type FamilyPermission,
} from './familyAccess.model.js'

function serializeGrant(doc: InstanceType<typeof FamilyAccessGrant>) {
  return {
    id: String(doc._id),
    accountUserId: String(doc.accountUserId),
    subjectProfileId: String(doc.subjectProfileId),
    granteeUserId: doc.granteeUserId ? String(doc.granteeUserId) : undefined,
    permissions: doc.permissions,
    consentVersion: doc.consentVersion,
    consentedAt: doc.consentedAt?.toISOString?.(),
    revokedAt: doc.revokedAt?.toISOString?.(),
    grantedByUserId: String(doc.grantedByUserId),
  }
}

export async function listAccessForProfile(accountUserId: string, profileId: string) {
  const profile = await PatientProfile.findOne({
    _id: profileId,
    accountUserId,
    deletedAt: null,
  })
  if (!profile) throw new ApiError(404, 'Patient profile not found', { code: 'PATIENT_NOT_FOUND' })

  const grants = await FamilyAccessGrant.find({
    accountUserId,
    subjectProfileId: profileId,
  }).sort({ createdAt: -1 })
  return grants.map(serializeGrant)
}

export async function upsertAccessForProfile(
  accountUserId: string,
  profileId: string,
  input: {
    permissions: FamilyPermission[]
    granteeUserId?: string
    consentVersion?: string
  },
) {
  const profile = await PatientProfile.findOne({
    _id: profileId,
    accountUserId,
    deletedAt: null,
  })
  if (!profile) throw new ApiError(404, 'Patient profile not found', { code: 'PATIENT_NOT_FOUND' })

  const invalid = input.permissions.filter((p) => !FAMILY_PERMISSIONS.includes(p))
  if (invalid.length) {
    throw new ApiError(400, `Invalid permissions: ${invalid.join(', ')}`, {
      code: 'VALIDATION_ERROR',
    })
  }

  const grant = await FamilyAccessGrant.create({
    accountUserId,
    subjectProfileId: profileId,
    granteeUserId: input.granteeUserId,
    permissions: input.permissions,
    consentVersion: input.consentVersion ?? 'v1',
    consentedAt: new Date(),
    grantedByUserId: accountUserId,
  })
  return serializeGrant(grant)
}

export async function revokeAccess(accountUserId: string, profileId: string, grantId?: string) {
  const filter: Record<string, unknown> = {
    accountUserId,
    subjectProfileId: profileId,
    revokedAt: null,
  }
  if (grantId) filter._id = grantId

  const result = await FamilyAccessGrant.updateMany(filter, { $set: { revokedAt: new Date() } })
  return { revoked: result.modifiedCount }
}

/** Account holder self profile always has full clinical access. */
export async function canAccessClinical(
  accountUserId: string,
  patientProfileId: string,
  permission: FamilyPermission,
): Promise<boolean> {
  const profile = await PatientProfile.findOne({
    _id: patientProfileId,
    accountUserId,
    deletedAt: null,
  })
  if (!profile) return false
  if (profile.isAccountHolder) return true

  const grant = await FamilyAccessGrant.findOne({
    accountUserId,
    subjectProfileId: patientProfileId,
    revokedAt: null,
    permissions: permission,
  })
  return Boolean(grant)
}

export async function assertClinicalAccess(
  accountUserId: string,
  patientProfileId: string,
  permission: FamilyPermission,
) {
  const ok = await canAccessClinical(accountUserId, patientProfileId, permission)
  if (!ok) {
    throw new ApiError(403, 'Missing family permission for this clinical resource', {
      code: 'FAMILY_PERMISSION_DENIED',
    })
  }
}

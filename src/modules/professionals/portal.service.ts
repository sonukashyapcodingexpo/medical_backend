import { ApiError } from '../../utils/ApiError.js'
import { ProfessionalApplication } from '../applications/application.model.js'
import { Professional } from '../catalog/professional.model.js'
import {
  dayNumberToWeekday,
  validateAvailabilityWindows,
  weekdayToDayNumber,
} from '../common/schedule.js'
import {
  getProfessionalEarningsSummary,
  listPayouts,
} from '../finance/finance.service.js'
import { ProfessionalAccount } from './professionalAccount.model.js'
import type { OperationalState } from './professionalAccount.model.js'

export async function assertPortalAccess(accountUserId: string) {
  const account = await ProfessionalAccount.findOne({ accountUserId })
  if (!account) {
    throw new ApiError(403, 'Professional portal not available', { code: 'PORTAL_FORBIDDEN' })
  }
  const application = await ProfessionalApplication.findById(account.applicationId)
  if (!application || application.status !== 'approved') {
    throw new ApiError(403, 'Application is not approved', { code: 'PORTAL_FORBIDDEN' })
  }
  if (account.operationalState !== 'active') {
    throw new ApiError(403, `Professional is ${account.operationalState}`, {
      code: 'PORTAL_INACTIVE',
    })
  }
  return { account, application }
}

/** Converts canonical catalog availability windows to the portal slot shape. */
function serializeCatalogAvailability(
  windows: Array<{ day: string; from: string; to: string; isAvailable?: boolean }> | undefined,
) {
  if (!windows?.length) return []
  return windows
    .map((w) => ({
      dayOfWeek: weekdayToDayNumber(w.day),
      day: w.day,
      startTime: w.from,
      endTime: w.to,
      isAvailable: w.isAvailable !== false,
    }))
    .filter((w) => w.dayOfWeek >= 0)
}

async function resolveCanonicalProfessional(account: InstanceType<typeof ProfessionalAccount>) {
  if (!account.publicProfessionalId) return null
  return Professional.findById(account.publicProfessionalId)
}

export async function getAvailability(accountUserId: string) {
  const { account } = await assertPortalAccess(accountUserId)
  const pro = await resolveCanonicalProfessional(account)
  if (pro) {
    return serializeCatalogAvailability(
      pro.availability as Array<{ day: string; from: string; to: string; isAvailable?: boolean }>,
    )
  }
  return []
}

export async function getPortalMe(accountUserId: string) {
  const { account, application } = await assertPortalAccess(accountUserId)
  const pro = await resolveCanonicalProfessional(account)
  const availability = pro
    ? serializeCatalogAvailability(
        pro.availability as Array<{ day: string; from: string; to: string; isAvailable?: boolean }>,
      )
    : []
  const earnings = await getProfessionalEarningsSummary(String(account._id))

  return {
    accountUserId,
    applicationId: String(application._id),
    role: application.role,
    operationalState: account.operationalState,
    publicProfessionalId: account.publicProfessionalId ?? undefined,
    published: Boolean(pro?.active && pro?.isAvailable),
    services: account.services,
    availability,
    earnings,
  }
}

export async function getMyPayouts(accountUserId: string, page = 1, limit = 50) {
  const { account } = await assertPortalAccess(accountUserId)
  if (!account.publicProfessionalId) return { items: [], page, limit, total: 0 }
  return listPayouts({ professionalId: account.publicProfessionalId, page, limit })
}

export async function putAvailability(
  accountUserId: string,
  slots: Array<{
    dayOfWeek: number
    startTime: string
    endTime: string
    isAvailable?: boolean
  }>,
) {
  const { account } = await assertPortalAccess(accountUserId)
  const pro = await resolveCanonicalProfessional(account)
  if (!pro) {
    throw new ApiError(409, 'Professional catalog profile is not linked yet', {
      code: 'PROFESSIONAL_NOT_LINKED',
    })
  }

  const normalized = validateAvailabilityWindows(
    slots.map((s) => ({
      day: dayNumberToWeekday(s.dayOfWeek),
      from: s.startTime.trim(),
      to: s.endTime.trim(),
      isAvailable: s.isAvailable !== false,
    })),
  )

  pro.set('availability', normalized)
  await pro.save()

  return serializeCatalogAvailability(normalized)
}

export async function setOperationalState(
  accountUserId: string,
  operationalState: OperationalState,
) {
  const account = await ProfessionalAccount.findOne({ accountUserId })
  if (!account) throw new ApiError(404, 'Professional account not found', { code: 'NOT_FOUND' })
  account.operationalState = operationalState
  await account.save()
  // Sync catalog availability when restricted/suspended/revoked
  if (account.publicProfessionalId && operationalState !== 'active') {
    await Professional.findByIdAndUpdate(account.publicProfessionalId, {
      $set: { isAvailable: false },
    })
  }
  return account
}

import { ApiError } from '../../utils/ApiError.js'
import { ProfessionalApplication } from '../applications/application.model.js'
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

export async function getPortalMe(accountUserId: string) {
  const { account, application } = await assertPortalAccess(accountUserId)
  return {
    accountUserId,
    applicationId: String(application._id),
    role: application.role,
    operationalState: account.operationalState,
    publicProfessionalId: account.publicProfessionalId ?? undefined,
    services: account.services,
    availability: account.availability ?? [],
    earnings: {
      simulated: true,
      accruedPaise: account.simulatedEarningsPaise,
      availablePaise: account.simulatedAvailablePaise,
      note: 'Account summary from API until commission ledger is live',
    },
  }
}

export async function getAvailability(accountUserId: string) {
  const { account } = await assertPortalAccess(accountUserId)
  return account.availability ?? []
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
  account.set(
    'availability',
    slots.map((s) => ({
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      isAvailable: s.isAvailable !== false,
    })),
  )
  await account.save()
  return account.availability ?? []
}

export async function setOperationalState(
  accountUserId: string,
  operationalState: OperationalState,
) {
  const account = await ProfessionalAccount.findOne({ accountUserId })
  if (!account) throw new ApiError(404, 'Professional account not found', { code: 'NOT_FOUND' })
  account.operationalState = operationalState
  await account.save()
  return account
}

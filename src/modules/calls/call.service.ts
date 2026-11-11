import { createHash, randomBytes } from 'node:crypto'
import { env } from '../../config/env.js'
import { ApiError } from '../../utils/ApiError.js'
import { assertCanJoinCall, loadBookingForCall } from './callAccess.service.js'
import { CallSession, type CallType } from './callSession.model.js'
import { buildAgoraRtcToken } from './agoraToken.js'

function resolveCallType(
  bookingMode: string,
  requested?: CallType,
): CallType {
  if (requested) {
    if (bookingMode === 'video' && requested === 'video') return 'video'
    if (bookingMode === 'on_call' && requested === 'audio') return 'audio'
    if (bookingMode === 'video' && requested === 'audio') return 'audio' // audio-only fallback OK
    throw new ApiError(400, 'callType is not valid for this booking mode', {
      code: 'CALL_TYPE_MISMATCH',
    })
  }
  if (bookingMode === 'video') return 'video'
  if (bookingMode === 'on_call') return 'audio'
  throw new ApiError(400, 'This booking mode does not support in-app calling', {
    code: 'CALL_NOT_SUPPORTED',
  })
}

function stubUid(userId: string): number {
  const hex = createHash('sha256').update(userId).digest('hex').slice(0, 8)
  const n = Number.parseInt(hex, 16) % 2_147_483_647
  return n === 0 ? 1 : n
}

export async function createCallSession(input: {
  userId: string
  role: string
  bookingId: string
  callType?: CallType
}) {
  const booking = await loadBookingForCall(input.bookingId)
  await assertCanJoinCall({ userId: input.userId, role: input.role, booking })

  if (!['Upcoming', 'Active'].includes(booking.status)) {
    throw new ApiError(409, 'Call not available for this booking status', {
      code: 'CALL_NOT_AVAILABLE',
    })
  }

  const callType = resolveCallType(booking.mode, input.callType)
  const channel = `hh-call-${String(booking._id)}`
  const uid = stubUid(input.userId)
  const ttl = env.AGORA_TOKEN_TTL_SECONDS ?? 3600

  const agoraConfigured = Boolean(env.AGORA_APP_ID && env.AGORA_APP_CERTIFICATE)
  let provider: 'stub' | 'agora' = 'stub'
  let token = randomBytes(24).toString('base64url')
  let appId = ''

  if (agoraConfigured && env.AGORA_ENABLED !== false) {
    provider = 'agora'
    appId = env.AGORA_APP_ID!
    token = buildAgoraRtcToken({
      appId: env.AGORA_APP_ID!,
      appCertificate: env.AGORA_APP_CERTIFICATE!,
      channelName: channel,
      uid,
      ttlSeconds: ttl,
    })
  } else if (env.isProd && env.AGORA_ENABLED !== false) {
    throw new ApiError(503, 'Call provider is not configured', { code: 'AGORA_NOT_CONFIGURED' })
  }

  const session = await CallSession.create({
    bookingId: booking._id,
    callType,
    provider,
    channel,
    createdByUserId: input.userId,
    startedAt: new Date(),
  })

  // Explicit shape — never include phone numbers.
  return {
    sessionId: String(session._id),
    bookingId: String(booking._id),
    callType,
    provider,
    appId,
    channel,
    token,
    uid,
    expiresInSeconds: ttl,
  }
}

/** @deprecated Prefer createCallSession — kept for Phase 3 clients. */
export async function createLegacyVideoSession(userId: string, role: string, bookingId: string) {
  return createCallSession({ userId, role, bookingId, callType: 'video' })
}

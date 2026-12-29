import { createHash, randomBytes } from 'node:crypto'
import { env } from '../../config/env.js'
import { ApiError } from '../../utils/ApiError.js'
import { assertCanJoinCall, loadBookingForCall } from './callAccess.service.js'
import { CallSession, type CallType } from './callSession.model.js'
import { buildAgoraRtcToken } from './agoraToken.js'
import { assertCallWindow } from './callWindow.js'
import { Assignment } from '../assignment/assignment.model.js'

const MAX_SHORT_TTL_SECONDS = 900

function resolveCallType(
  bookingMode: string,
  requested?: CallType,
): CallType {
  if (requested) {
    if (bookingMode === 'video' && requested === 'video') return 'video'
    if (bookingMode === 'on_call' && requested === 'audio') return 'audio'
    if (bookingMode === 'video' && requested === 'audio') return 'audio'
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

async function assertJoinableBooking(input: {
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

  // Validate booking mode supports calling before checking time window.
  const callType = resolveCallType(booking.mode, input.callType)

  if (!booking.professionalId) {
    throw new ApiError(409, 'A professional has not been assigned to this call', {
      code: 'CALL_NOT_ASSIGNED',
    })
  }
  if (
    booking.currentAssignmentId &&
    !(await Assignment.exists({
      _id: booking.currentAssignmentId,
      bookingId: booking._id,
      professionalId: booking.professionalId,
      status: { $in: ['accepted', 'assigned'] },
    }))
  ) {
    throw new ApiError(409, 'Professional assignment is not ready for this call', {
      code: 'CALL_NOT_ASSIGNED',
    })
  }

  assertCallWindow(booking.scheduledDate, booking.scheduledSlotStart, booking.scheduledSlotEnd)
  return { booking, callType }
}

function issueToken(channel: string, uid: number) {
  // Keep TTL bounded so already-issued tokens expire quickly if a call ends.
  const ttl = Math.min(env.AGORA_TOKEN_TTL_SECONDS ?? MAX_SHORT_TTL_SECONDS, MAX_SHORT_TTL_SECONDS)
  const agoraConfigured = Boolean(env.AGORA_APP_ID && env.AGORA_APP_CERTIFICATE)

  if (agoraConfigured && env.AGORA_ENABLED !== false) {
    return {
      provider: 'agora' as const,
      appId: env.AGORA_APP_ID!,
      token: buildAgoraRtcToken({
        appId: env.AGORA_APP_ID!,
        appCertificate: env.AGORA_APP_CERTIFICATE!,
        channelName: channel,
        uid,
        ttlSeconds: ttl,
      }),
      expiresInSeconds: ttl,
    }
  }
  if (env.isProd && env.AGORA_ENABLED !== false) {
    throw new ApiError(503, 'Call provider is not configured', { code: 'AGORA_NOT_CONFIGURED' })
  }
  return {
    provider: 'stub' as const,
    appId: '',
    token: randomBytes(24).toString('base64url'),
    expiresInSeconds: ttl,
  }
}

export async function createCallSession(input: {
  userId: string
  role: string
  bookingId: string
  callType?: CallType
}) {
  const { booking, callType } = await assertJoinableBooking(input)

  const ended = await CallSession.exists({
    bookingId: booking._id,
    $or: [{ status: 'ended' }, { endedAt: { $exists: true } }],
  })
  if (ended) {
    throw new ApiError(409, 'This call has ended', { code: 'CALL_ENDED' })
  }

  const channel = `hh-call-${String(booking._id)}`
  const uid = stubUid(input.userId)
  const issued = issueToken(channel, uid)

  let session
  try {
    session = await CallSession.findOneAndUpdate(
      { bookingId: booking._id, status: 'active' },
      {
        $setOnInsert: {
          bookingId: booking._id,
          callType,
          provider: issued.provider,
          status: 'active',
          channel,
          createdByUserId: input.userId,
          startedAt: new Date(),
        },
      },
      { upsert: true, new: true },
    )
  } catch (err) {
    const code =
      typeof err === 'object' && err && 'code' in err ? (err as { code?: number }).code : undefined
    if (code !== 11000) throw err
    session = await CallSession.findOne({ bookingId: booking._id, status: 'active' })
    if (!session) {
      throw new ApiError(409, 'This call has ended', { code: 'CALL_ENDED' })
    }
  }

  return {
    sessionId: String(session._id),
    bookingId: String(booking._id),
    status: session.status,
    callType,
    provider: issued.provider,
    appId: issued.appId,
    channel,
    token: issued.token,
    uid,
    expiresInSeconds: issued.expiresInSeconds,
  }
}

export async function renewCallToken(input: {
  userId: string
  role: string
  sessionId: string
}) {
  const session = await CallSession.findById(input.sessionId)
  if (!session) throw new ApiError(404, 'Call session not found', { code: 'CALL_NOT_FOUND' })
  if (session.status === 'ended' || session.endedAt) {
    throw new ApiError(409, 'This call has ended', { code: 'CALL_ENDED' })
  }
  await assertJoinableBooking({
    userId: input.userId,
    role: input.role,
    bookingId: String(session.bookingId),
    callType: session.callType,
  })
  const uid = stubUid(input.userId)
  const issued = issueToken(session.channel, uid)
  return {
    sessionId: String(session._id),
    status: session.status,
    provider: issued.provider,
    appId: issued.appId,
    channel: session.channel,
    token: issued.token,
    uid,
    expiresInSeconds: issued.expiresInSeconds,
  }
}

export async function endCallSession(input: { userId: string; role: string; sessionId: string }) {
  const session = await CallSession.findById(input.sessionId)
  if (!session) throw new ApiError(404, 'Call session not found', { code: 'CALL_NOT_FOUND' })
  const booking = await loadBookingForCall(String(session.bookingId))
  await assertCanJoinCall({ userId: input.userId, role: input.role, booking })
  await CallSession.updateMany(
    { bookingId: booking._id, status: 'active' },
    { $set: { status: 'ended', endedAt: new Date() } },
  )
  return { sessionId: String(session._id), status: 'ended' as const, ended: true }
}

export async function getCallSessionStatus(input: { userId: string; role: string; sessionId: string }) {
  const session = await CallSession.findById(input.sessionId)
  if (!session) throw new ApiError(404, 'Call session not found', { code: 'CALL_NOT_FOUND' })
  const booking = await loadBookingForCall(String(session.bookingId))
  await assertCanJoinCall({ userId: input.userId, role: input.role, booking })
  const ended = session.status === 'ended' || Boolean(session.endedAt)
  return {
    sessionId: String(session._id),
    status: ended ? ('ended' as const) : ('active' as const),
    ended,
  }
}

/** @deprecated Prefer createCallSession — kept for Phase 3 clients. */
export async function createLegacyVideoSession(userId: string, role: string, bookingId: string) {
  return createCallSession({ userId, role, bookingId, callType: 'video' })
}

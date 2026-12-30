import { createHash, randomBytes } from 'node:crypto'
import { env } from '../../config/env.js'
import { ApiError } from '../../utils/ApiError.js'
import { assertCanJoinCall, hasCallAssignment, loadBookingForCall } from './callAccess.service.js'
import { CallSession, type CallType } from './callSession.model.js'
import { buildAgoraRtcToken } from './agoraToken.js'
import { assertCallWindow } from './callWindow.js'
import { bookingContext, closeCall, hasEndedCall, isLiveCallDemo } from './callLifecycle.js'
import type { BookingDocument } from '../bookings/booking.model.js'

const MAX_SHORT_TTL_SECONDS = 120
const JOIN_SPACING_MS = 1500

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

function callUid(userId: string): number {
  const hex = createHash('sha256').update(userId).digest('hex').slice(0, 8)
  const n = Number.parseInt(hex, 16) % 2_147_483_647
  return n === 0 ? 1 : n
}

type Actor = { userId: string; role: string }
type SessionRequest = Actor & { sessionId: string }

async function requireLiveBooking(booking: BookingDocument, requested?: CallType) {
  if (!['Upcoming', 'Active'].includes(booking.status)) {
    throw new ApiError(409, 'Call not available for this booking status', {
      code: 'CALL_NOT_AVAILABLE',
    })
  }

  // Validate booking mode supports calling before checking time window.
  const callType = resolveCallType(booking.mode, requested)

  if (!(await hasCallAssignment(booking))) {
    throw new ApiError(409, 'Professional assignment is not ready for this call', {
      code: 'CALL_NOT_ASSIGNED',
    })
  }

  if (booking.callDemoExpiresAt) {
    if (!isLiveCallDemo(booking)) throw new ApiError(409, 'Call demo unavailable or expired', { code: 'DEMO_EXPIRED' })
  } else {
    assertCallWindow(booking.scheduledDate, booking.scheduledSlotStart, booking.scheduledSlotEnd)
  }
  return callType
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

function callEnded() {
  return new ApiError(409, 'This call has ended', { code: 'CALL_ENDED' })
}

export async function createCallSession(input: Actor & { bookingId: string; callType?: CallType }) {
  const booking = await loadBookingForCall(input.bookingId)
  await assertCanJoinCall({ ...input, booking })
  const callType = await requireLiveBooking(booking, input.callType)
  const context = bookingContext(booking)
  const active = { bookingId: booking._id, status: 'active' }
  // A deliberate hangup is final. Retiring an old assignment or slot is not.
  if (await hasEndedCall(booking)) throw callEnded()

  // A concurrent join may already have created the room. Both parties must
  // sign the persisted channel, never their independently generated candidate.
  const uid = callUid(input.userId)
  for (let attempt = 0; attempt < 2; attempt++) {
    const requestedAt = Date.now()
    let session
    try {
      session = await CallSession.findOneAndUpdate(active, {
        $setOnInsert: {
          ...active,
          bookingContext: context,
          channel: `hh-call-${booking._id}-${randomBytes(8).toString('hex')}`,
          provider: env.AGORA_ENABLED && env.AGORA_APP_ID && env.AGORA_APP_CERTIFICATE ? 'agora' : 'stub',
          callType,
          createdByUserId: input.userId,
          startedAt: new Date(requestedAt),
        },
      }, { upsert: true, new: true })
    } catch (err) {
      if ((err as { code?: number })?.code !== 11000) throw err
      session = await CallSession.findOne(active)
      if (!session) throw callEnded()
    }

    const current = await loadBookingForCall(input.bookingId)
    if (bookingContext(current) !== context || !['Upcoming', 'Active'].includes(current.status)) {
      if (session.bookingContext === context) await closeCall({ _id: session._id })
      throw callEnded()
    }
    if (session.bookingContext !== context) {
      // This also retires legacy, booking-only channels on first use.
      await closeCall({ _id: session._id })
      continue
    }
    if (await hasEndedCall(booking)) {
      await closeCall({ _id: session._id })
      throw callEnded()
    }
    // Stagger initial signaling when two browsers open a new room together.
    // Compare server request times so client clock differences do not matter.
    const elapsed = Math.max(0, requestedAt - session.startedAt.getTime())
    const joinDelayMs = String(session.createdByUserId) === input.userId
      ? 0 : Math.max(0, JOIN_SPACING_MS - elapsed)
    return {
      sessionId: String(session._id),
      joinDelayMs,
      bookingId: String(booking._id),
      status: session.status,
      callType,
      channel: session.channel,
      uid,
      ...issueToken(session.channel, uid),
    }
  }
  throw callEnded()
}

// Reads and renewals must still refer to the current appointment, even when
// another API instance changed it or an earlier notification was interrupted.
async function readSession(input: SessionRequest) {
  const session = await CallSession.findById(input.sessionId).lean()
  if (!session) throw new ApiError(404, 'Call session not found', { code: 'CALL_NOT_FOUND' })
  const booking = await loadBookingForCall(String(session.bookingId))
  await assertCanJoinCall({ ...input, booking })
  if (session.status === 'ended' || session.endedAt) return { session, ended: true }

  try {
    if (session.bookingContext !== bookingContext(booking)) throw callEnded()
    await requireLiveBooking(booking, session.callType)
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
    await closeCall({ _id: session._id })
    return { session, ended: true }
  }
  return { session, ended: false }
}

export async function renewCallToken(input: SessionRequest) {
  const { session, ended } = await readSession(input)
  if (ended) throw callEnded()
  const uid = callUid(input.userId)
  return {
    sessionId: String(session._id),
    status: session.status,
    channel: session.channel,
    uid,
    ...issueToken(session.channel, uid),
  }
}

export async function endCallSession(input: SessionRequest) {
  const { session, ended } = await readSession(input)
  if (!ended) await closeCall({ _id: session._id }, 'hangup')
  return { sessionId: String(session._id), status: 'ended' as const, ended: true }
}

export async function getCallSessionStatus(input: SessionRequest) {
  const { session, ended } = await readSession(input)
  return { sessionId: String(session._id), status: ended ? 'ended' : 'active', ended }
}

/** @deprecated Prefer createCallSession — kept for Phase 3 clients. */
export async function createLegacyVideoSession(userId: string, role: string, bookingId: string) {
  return createCallSession({ userId, role, bookingId, callType: 'video' })
}

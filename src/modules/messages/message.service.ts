import { Types } from 'mongoose'
import { ApiError } from '../../utils/ApiError.js'
import { User } from '../auth/user.model.js'
import { Message, MessageThread } from './message.model.js'

function assertParticipant(thread: InstanceType<typeof MessageThread>, userId: string) {
  const ok = thread.participantIds.some((id) => String(id) === userId)
  if (!ok) throw new ApiError(403, 'Not a participant', { code: 'FORBIDDEN' })
}

export async function listThreads(userId: string) {
  const rows = await MessageThread.find({ participantIds: userId }).sort({ lastMessageAt: -1 }).limit(100)
  const others = new Set<string>()
  for (const t of rows) {
    for (const p of t.participantIds) {
      if (String(p) !== userId) others.add(String(p))
    }
  }
  const users = await User.find({ _id: { $in: [...others] } }).select('name role')
  const byId = new Map(users.map((u) => [String(u._id), u]))

  return rows.map((t) => {
    const otherId = t.participantIds.map(String).find((id) => id !== userId)
    const other = otherId ? byId.get(otherId) : undefined
    return {
      id: String(t._id),
      subject: t.subject ?? undefined,
      bookingId: t.bookingId ? String(t.bookingId) : undefined,
      lastMessageAt: t.lastMessageAt?.toISOString?.(),
      preview: t.lastPreview,
      peerName: other?.name ?? 'Care team',
      peerRole: other?.role ?? 'support',
    }
  })
}

export async function createThread(
  userId: string,
  input: { peerUserId: string; subject?: string; bookingId?: string; body?: string },
) {
  if (!input.peerUserId || input.peerUserId === userId) {
    throw new ApiError(400, 'Valid peerUserId required', { code: 'VALIDATION_ERROR' })
  }
  const peer = await User.findById(input.peerUserId)
  if (!peer) throw new ApiError(404, 'Peer user not found', { code: 'NOT_FOUND' })

  const thread = await MessageThread.create({
    participantIds: [userId, input.peerUserId],
    subject: input.subject,
    bookingId: input.bookingId,
    lastMessageAt: new Date(),
    lastPreview: input.body?.slice(0, 160) ?? '',
  })

  if (input.body?.trim()) {
    await Message.create({
      threadId: thread._id,
      senderId: userId,
      body: input.body.trim(),
      readBy: [userId],
    })
  }

  return { id: String(thread._id) }
}

export async function getThread(userId: string, threadId: string) {
  const thread = await MessageThread.findById(threadId)
  if (!thread) throw new ApiError(404, 'Thread not found', { code: 'NOT_FOUND' })
  assertParticipant(thread, userId)
  const messages = await Message.find({ threadId }).sort({ createdAt: 1 }).limit(200)
  return {
    id: String(thread._id),
    subject: thread.subject ?? undefined,
    messages: messages.map((m) => ({
      id: String(m._id),
      senderId: String(m.senderId),
      body: m.body,
      createdAt: (m as { createdAt?: Date }).createdAt?.toISOString?.() ?? undefined,
      mine: String(m.senderId) === userId,
    })),
  }
}

export async function postMessage(userId: string, threadId: string, body: string) {
  if (!body.trim()) throw new ApiError(400, 'Message body required', { code: 'VALIDATION_ERROR' })
  const thread = await MessageThread.findById(threadId)
  if (!thread) throw new ApiError(404, 'Thread not found', { code: 'NOT_FOUND' })
  assertParticipant(thread, userId)
  const msg = await Message.create({
    threadId,
    senderId: userId,
    body: body.trim(),
    readBy: [userId],
  })
  thread.lastMessageAt = new Date()
  thread.lastPreview = body.trim().slice(0, 160)
  await thread.save()
  return {
    id: String(msg._id),
    senderId: userId,
    body: msg.body,
    mine: true,
  }
}

export async function markThreadRead(userId: string, threadId: string) {
  const thread = await MessageThread.findById(threadId)
  if (!thread) throw new ApiError(404, 'Thread not found', { code: 'NOT_FOUND' })
  assertParticipant(thread, userId)
  await Message.updateMany(
    { threadId, readBy: { $ne: new Types.ObjectId(userId) } },
    { $addToSet: { readBy: userId } },
  )
  return { ok: true }
}

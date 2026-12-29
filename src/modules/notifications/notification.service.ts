import { ApiError } from '../../utils/ApiError.js'
import { withJobLock } from '../jobs/jobLock.service.js'
import { Notification, NotificationPreference } from './notification.model.js'

const MAX_DELIVERY_ATTEMPTS = 3

function serialize(doc: InstanceType<typeof Notification>) {
  return {
    id: String(doc._id),
    userId: String(doc.userId),
    channel: doc.channel,
    templateKey: doc.templateKey,
    title: doc.title,
    body: doc.body,
    data: doc.data,
    readAt: doc.readAt?.toISOString?.(),
    deliveryStatus: doc.deliveryStatus,
    provider: doc.provider ?? undefined,
    externalMessageId: doc.externalMessageId ?? undefined,
    lastError: doc.lastError ?? undefined,
    attempts: doc.attempts,
    createdAt: doc.createdAt?.toISOString?.(),
  }
}

/** Non-blocking enqueue — deduplicates when dedupeKey is provided. */
export async function enqueueNotificationDeduped(input: {
  userId: string
  channel?: 'in_app' | 'email' | 'sms' | 'push'
  templateKey: string
  title: string
  body: string
  data?: unknown
  bookingId?: string
  paymentId?: string
  dedupeKey?: string
}): Promise<{ notification: ReturnType<typeof serialize> | null; duplicate: boolean }> {
  const channel = input.channel ?? 'in_app'
  const prefs = await NotificationPreference.findOne({ userId: input.userId })
  const muted =
    prefs &&
    (prefs.channels?.[channel] === false ||
      prefs.mutedTemplateKeys?.includes(input.templateKey))

  try {
    const created = await Notification.create({
      ...input,
      channel,
      deliveryStatus: muted ? 'skipped' : 'queued',
      attempts: 0,
      ...(muted ? { lastError: 'Muted by preference' } : {}),
    })
    return { notification: serialize(created), duplicate: false }
  } catch (err) {
    const code =
      typeof err === 'object' && err && 'code' in err ? (err as { code?: number }).code : undefined
    if (code === 11000 && input.dedupeKey) {
      return { notification: null, duplicate: true }
    }
    throw err
  }
}

export async function enqueueNotification(input: {
  userId: string
  channel?: 'in_app' | 'email' | 'sms' | 'push'
  templateKey: string
  title: string
  body: string
  data?: unknown
  bookingId?: string
  paymentId?: string
  dedupeKey?: string
}) {
  const res = await enqueueNotificationDeduped(input)
  return res.notification!
}

export async function listNotifications(userId: string) {
  const rows = await Notification.find({ userId }).sort({ createdAt: -1 }).limit(50)
  return rows.map(serialize)
}

export async function markRead(userId: string, notificationId: string) {
  const row = await Notification.findOneAndUpdate(
    { _id: notificationId, userId },
    { $set: { readAt: new Date() } },
    { new: true },
  )
  if (!row) throw new ApiError(404, 'Notification not found', { code: 'NOT_FOUND' })
  return serialize(row)
}

export async function upsertPreferences(
  userId: string,
  input: {
    channels?: Partial<Record<'in_app' | 'email' | 'sms' | 'push', boolean>>
    mutedTemplateKeys?: string[]
  },
) {
  const prefs = await NotificationPreference.findOneAndUpdate(
    { userId },
    {
      $set: {
        ...(input.channels ? { channels: input.channels } : {}),
        ...(input.mutedTemplateKeys ? { mutedTemplateKeys: input.mutedTemplateKeys } : {}),
      },
      $setOnInsert: { userId },
    },
    { upsert: true, new: true },
  )
  return {
    userId: String(prefs.userId),
    channels: prefs.channels,
    mutedTemplateKeys: prefs.mutedTemplateKeys,
  }
}

/**
 * Drain queued notifications via channel providers with truthful delivery status
 * and bounded exponential backoff. Safe under JobLock.
 */
export async function drainNotificationQueue(limit = 50) {
  const { sendEmail, sendPush, sendSms } = await import('./providers/delivery.providers.js')
  const { User } = await import('../auth/user.model.js')

  return withJobLock('drainNotifications', `batch-${Date.now()}`, async () => {
    const now = new Date()
    const queued = await Notification.find({
      deliveryStatus: 'queued',
      $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }],
    })
      .sort({ createdAt: 1 })
      .limit(limit)

    let sent = 0
    let failed = 0
    let skipped = 0
    for (const note of queued) {
      note.attempts += 1
      try {
        if (note.channel === 'in_app') {
          note.provider = 'in_app'
          note.deliveryStatus = 'sent'
          note.lastError = undefined
          note.nextAttemptAt = undefined
          sent += 1
          await note.save()
          continue
        }

        const user = await User.findById(note.userId)
        let result: {
          ok: boolean
          status: 'sent' | 'skipped' | 'failed'
          provider: string
          messageId?: string
          detail?: string
        }

        if (note.channel === 'email') {
          if (!user?.email) {
            result = { ok: false, status: 'skipped', provider: 'none', detail: 'Missing email address' }
          } else {
            const safeTitle = note.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            const safeBody = note.body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            result = await sendEmail({
              to: user.email,
              subject: note.title,
              text: note.body,
              html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#143A28;max-width:560px;margin:0 auto"><h2 style="margin:0 0 12px">${safeTitle}</h2><p style="margin:0;white-space:pre-line">${safeBody}</p></div>`,
            })
          }
        } else if (note.channel === 'sms') {
          if (!user?.phone) {
            result = { ok: false, status: 'skipped', provider: 'none', detail: 'Missing phone number' }
          } else {
            result = await sendSms({ to: user.phone, body: note.body })
          }
        } else {
          result = await sendPush({
            userId: String(note.userId),
            title: note.title,
            body: note.body,
          })
        }

        note.provider = result.provider
        if (result.status === 'sent' && result.ok) {
          note.deliveryStatus = 'sent'
          note.externalMessageId = result.messageId
          note.lastError = undefined
          note.nextAttemptAt = undefined
          sent += 1
        } else if (result.status === 'skipped') {
          note.deliveryStatus = 'skipped'
          note.lastError = result.detail ?? 'Channel not configured'
          note.nextAttemptAt = undefined
          skipped += 1
        } else {
          throw new Error(result.detail ?? 'Delivery failed')
        }
      } catch (error) {
        note.lastError = error instanceof Error ? error.message : 'send failed'
        if (note.attempts >= MAX_DELIVERY_ATTEMPTS) {
          note.deliveryStatus = 'failed'
          note.nextAttemptAt = undefined
        } else {
          note.deliveryStatus = 'queued'
          const delayMs = Math.min(60_000 * 2 ** (note.attempts - 1), 30 * 60_000)
          note.nextAttemptAt = new Date(Date.now() + delayMs)
        }
        failed += 1
      }
      await note.save()
    }
    return { processed: queued.length, sent, skipped, failed }
  })
}

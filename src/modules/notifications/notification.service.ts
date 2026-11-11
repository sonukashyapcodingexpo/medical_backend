import { ApiError } from '../../utils/ApiError.js'
import { withJobLock } from '../jobs/jobLock.service.js'
import { Notification, NotificationPreference } from './notification.model.js'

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
    attempts: doc.attempts,
    createdAt: doc.createdAt?.toISOString?.(),
  }
}

/** Non-blocking enqueue — never await delivery from booking/payment critical paths. */
export async function enqueueNotification(input: {
  userId: string
  channel?: 'in_app' | 'email' | 'sms' | 'push'
  templateKey: string
  title: string
  body: string
  data?: unknown
  bookingId?: string
  paymentId?: string
}) {
  const channel = input.channel ?? 'in_app'
  const prefs = await NotificationPreference.findOne({ userId: input.userId })
  if (prefs) {
    const enabled = prefs.channels?.[channel]
    if (enabled === false || prefs.mutedTemplateKeys?.includes(input.templateKey)) {
      const skipped = await Notification.create({
        ...input,
        channel,
        deliveryStatus: 'skipped',
        attempts: 0,
        lastError: 'Muted by preference',
      })
      return serialize(skipped)
    }
  }

  const created = await Notification.create({
    ...input,
    channel,
    deliveryStatus: 'queued',
    attempts: 0,
  })
  return serialize(created)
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

/** Drain queued notifications via channel providers. Safe under JobLock. */
export async function drainNotificationQueue(limit = 50) {
  const { sendEmail, sendPush, sendSms } = await import('./providers/delivery.providers.js')
  const { User } = await import('../auth/user.model.js')

  return withJobLock('drainNotifications', `batch-${Date.now()}`, async () => {
    const queued = await Notification.find({ deliveryStatus: 'queued' })
      .sort({ createdAt: 1 })
      .limit(limit)

    let sent = 0
    let failed = 0
    for (const note of queued) {
      note.attempts += 1
      try {
        let result: { ok: boolean; provider: string; detail?: string } = {
          ok: true,
          provider: 'in_app',
        }
        if (note.channel === 'email') {
          const user = await User.findById(note.userId)
          result = await sendEmail({
            to: user?.email ?? 'unknown@example.com',
            subject: note.title,
            text: note.body,
          })
        } else if (note.channel === 'sms') {
          const user = await User.findById(note.userId)
          result = await sendSms({ to: user?.phone ?? '', body: note.body })
        } else if (note.channel === 'push') {
          result = await sendPush({
            userId: String(note.userId),
            title: note.title,
            body: note.body,
          })
        }
        if (!result.ok) throw new Error(result.detail ?? 'delivery failed')
        note.deliveryStatus = 'sent'
        note.lastError = undefined
        sent += 1
      } catch (error) {
        note.deliveryStatus = note.attempts >= 3 ? 'failed' : 'queued'
        note.lastError = error instanceof Error ? error.message : 'send failed'
        failed += 1
      }
      await note.save()
    }
    return { processed: queued.length, sent, failed }
  })
}

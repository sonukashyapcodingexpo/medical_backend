import { Types } from 'mongoose'
import { logger } from '../../config/logger.js'
import { AppSettings } from '../admin/appSettings.model.js'
import { writeAudit } from '../admin/auditLog.model.js'
import { ProfessionalDocument } from '../applications/application.model.js'
import { Booking } from '../bookings/booking.model.js'
import { expireReservations } from '../bookings/booking.service.js'
import { Professional } from '../catalog/professional.model.js'
import { todayInKolkataIso } from '../common/schedule.js'
import {
  drainNotificationQueue,
  enqueueNotificationDeduped,
} from '../notifications/notification.service.js'
import { ProfessionalAccount } from '../professionals/professionalAccount.model.js'
import { withJobLock } from './jobLock.service.js'

const BATCH_SIZE = 100

function nextDayKolkataIso(now = new Date()): string {
  const todayIso = todayInKolkataIso(now)
  const [y, m, d] = todayIso.split('-').map(Number)
  const dt = new Date(Date.UTC(y!, m! - 1, d! + 1))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
}

export async function runExpireReservationsJob() {
  return withJobLock('expireReservations', 'cron', async () => expireReservations())
}

/**
 * Idempotent reminder job for ALL upcoming paid bookings tomorrow (Asia/Kolkata).
 * Uses cursor pagination so it never stops at 100, and dedupeKey so retries never duplicate.
 */
export async function runSendRemindersJob(now = new Date()) {
  return withJobLock('sendReminders', 'cron', async () => {
    const date = nextDayKolkataIso(now)
    let lastId: Types.ObjectId | null = null
    let enqueued = 0
    let duplicates = 0

    while (true) {
      const filter: Record<string, unknown> = {
        status: 'Upcoming',
        scheduledDate: date,
      }
      if (lastId) filter._id = { $gt: lastId }

      const batch = await Booking.find(filter).sort({ _id: 1 }).limit(BATCH_SIZE)
      if (!batch.length) break

      for (const booking of batch) {
        const dedupeKey = `reminder:${String(booking._id)}:booking.reminder:${date}`
        const res = await enqueueNotificationDeduped({
          userId: String(booking.accountUserId),
          channel: 'in_app',
          templateKey: 'booking.reminder',
          title: 'Appointment reminder',
          body: `Reminder: ${booking.serviceTitle} on ${booking.scheduledDate} (${booking.scheduledSlotStart})`,
          bookingId: String(booking._id),
          dedupeKey,
          data: { bookingId: String(booking._id), scheduledDate: date },
        })
        if (res.duplicate) duplicates += 1
        else enqueued += 1
      }

      lastId = batch[batch.length - 1]!._id
      if (batch.length < BATCH_SIZE) break
    }

    return { date, enqueued, duplicates }
  })
}

export async function runDrainNotificationsJob(limit = 50) {
  return drainNotificationQueue(limit)
}

/**
 * Scans approved professional accounts for expiring or expired documents.
 * Warns within AppSettings.credentialExpiryWarningDays (default 30 days)
 * and automatically sets operationalState='credentials_expired' + isAvailable=false once expired.
 */
export async function runFlagExpiredCredentialsJob(now = new Date()) {
  return withJobLock('flagExpiredCredentials', 'cron', async () => {
    const settings = await AppSettings.findOne({ key: 'default' })
    const warningDays =
      typeof settings?.credentialExpiryWarningDays === 'number'
        ? settings.credentialExpiryWarningDays
        : 30
    const warnCutoff = new Date(now.getTime() + warningDays * 24 * 60 * 60 * 1000)

    let warningsEnqueued = 0
    let newlyFlagged = 0
    let lastId: Types.ObjectId | null = null

    while (true) {
      const filter: Record<string, unknown> = { operationalState: 'active' }
      if (lastId) filter._id = { $gt: lastId }
      const batch = await ProfessionalAccount.find(filter).sort({ _id: 1 }).limit(BATCH_SIZE)
      if (!batch.length) break

      for (const account of batch) {
        const docs = await ProfessionalDocument.find({
          applicationId: account.applicationId,
          expiresAt: { $ne: null },
        })
        if (!docs.length) continue

        let earliestExpiry: Date | null = null
        let hasExpired = false
        for (const doc of docs) {
          if (!doc.expiresAt) continue
          if (!earliestExpiry || doc.expiresAt < earliestExpiry) earliestExpiry = doc.expiresAt
          if (doc.expiresAt.getTime() <= now.getTime()) {
            hasExpired = true
          } else if (doc.expiresAt.getTime() <= warnCutoff.getTime()) {
            const iso = doc.expiresAt.toISOString().slice(0, 10)
            const res = await enqueueNotificationDeduped({
              userId: String(account.accountUserId),
              channel: 'in_app',
              templateKey: 'credentials.expiring',
              title: 'Credential expiring soon',
              body: `Your document "${doc.key}" expires on ${iso}. Upload a renewed copy to avoid account pause.`,
              dedupeKey: `cred-warn:${String(account._id)}:${String(doc._id)}:${iso}`,
            })
            if (!res.duplicate) warningsEnqueued += 1
          }
        }

        if (earliestExpiry) {
          account.credentialsNextExpiryAt = earliestExpiry
        }

        if (hasExpired) {
          account.operationalState = 'credentials_expired'
          await account.save()
          if (account.publicProfessionalId) {
            await Professional.findByIdAndUpdate(account.publicProfessionalId, {
              $set: { isAvailable: false },
            })
          }
          await writeAudit({
            actorUserId: String(account.accountUserId),
            actorRole: 'system',
            action: 'professional.credentials_expired',
            entityType: 'ProfessionalAccount',
            entityId: String(account._id),
            after: { operationalState: 'credentials_expired' },
          })
          await enqueueNotificationDeduped({
            userId: String(account.accountUserId),
            channel: 'in_app',
            templateKey: 'credentials.expired',
            title: 'Account paused: credential expired',
            body: 'One or more required credentials expired. Please submit renewed documents for review.',
            dedupeKey: `cred-exp:${String(account._id)}:${todayInKolkataIso(now)}`,
          })
          newlyFlagged += 1
        } else if (earliestExpiry) {
          await account.save()
        }
      }

      lastId = batch[batch.length - 1]!._id
      if (batch.length < BATCH_SIZE) break
    }

    const alreadyFlagged = await ProfessionalAccount.countDocuments({
      operationalState: 'credentials_expired',
    })
    return {
      configured: true,
      warningDays,
      warningsEnqueued,
      newlyFlagged,
      alreadyFlagged,
    }
  })
}

export function startBackgroundScheduler(): () => void {
  let running = false
  const consecutiveFailures = new Map<string, number>()

  const safeRun = async (name: string, fn: () => Promise<unknown>) => {
    try {
      await fn()
      consecutiveFailures.set(name, 0)
    } catch (err) {
      const count = (consecutiveFailures.get(name) ?? 0) + 1
      consecutiveFailures.set(name, count)
      logger.error({ err, job: name, consecutiveFailures: count }, 'Background job failed')
    }
  }

  const fastTick = async () => {
    if (running) return
    running = true
    try {
      await safeRun('expireReservations', runExpireReservationsJob)
      await safeRun('drainNotifications', () => runDrainNotificationsJob(50))
    } finally {
      running = false
    }
  }

  const reminderTimer = setInterval(() => {
    void safeRun('sendReminders', () => runSendRemindersJob())
  }, 60 * 60 * 1000)
  reminderTimer.unref()

  const fastTimer = setInterval(() => {
    void fastTick()
  }, 60 * 1000)
  fastTimer.unref()

  logger.info('Background job scheduler started (expire: 60s, drain: 60s, reminders: 1h, IST)')

  return () => {
    clearInterval(fastTimer)
    clearInterval(reminderTimer)
  }
}

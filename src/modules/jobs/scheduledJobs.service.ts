import { Booking } from '../bookings/booking.model.js'
import { expireReservations } from '../bookings/booking.service.js'
import { enqueueNotification } from '../notifications/notification.service.js'
import { ProfessionalAccount } from '../professionals/professionalAccount.model.js'
import { withJobLock } from './jobLock.service.js'

export async function runExpireReservationsJob() {
  return withJobLock('expireReservations', 'cron', async () => expireReservations())
}

/** Reminder stubs for upcoming paid bookings in the next 24h. */
export async function runSendRemindersJob() {
  return withJobLock('sendReminders', 'cron', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const date = tomorrow.toISOString().slice(0, 10)

    const bookings = await Booking.find({
      status: 'Upcoming',
      scheduledDate: date,
    }).limit(100)

    let enqueued = 0
    for (const booking of bookings) {
      await enqueueNotification({
        userId: String(booking.accountUserId),
        templateKey: 'booking.reminder',
        title: 'Appointment reminder',
        body: `Reminder: ${booking.serviceTitle} on ${booking.scheduledDate}`,
        bookingId: String(booking._id),
        data: { bookingId: String(booking._id) },
      })
      enqueued += 1
    }
    return { enqueued }
  })
}

/** Drive OperationalState credentials_expired for accounts flagged in steps (stub scan). */
export async function runFlagExpiredCredentialsJob() {
  return withJobLock('flagExpiredCredentials', 'cron', async () => {
    // Phase 6 stub: no credential expiry dates yet — returns count 0 until product defines fields.
    const restricted = await ProfessionalAccount.countDocuments({
      operationalState: 'credentials_expired',
    })
    return { alreadyFlagged: restricted, newlyFlagged: 0 }
  })
}

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { User } from '../src/modules/auth/user.model.js'
import { Notification } from '../src/modules/notifications/notification.model.js'
import { enqueueNotification } from '../src/modules/notifications/notification.service.js'
import { runSendRemindersJob } from '../src/modules/jobs/scheduledJobs.service.js'
import { Booking } from '../src/modules/bookings/booking.model.js'

describe('Phase 6 notifications + jobs', () => {
  let mongo: MongoMemoryServer
  const app = createApp()
  let token = ''
  let adminToken = ''
  let userId = ''

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())

    const user = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Notify User',
      email: 'notify@example.com',
      password: 'secret12',
    })
    token = user.body.data.tokens.accessToken
    userId = user.body.data.user.id

    const admin = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Notify Admin',
      email: 'notify-admin@example.com',
      password: 'secret12',
    })
    await User.findByIdAndUpdate(admin.body.data.user.id, { $set: { role: 'admin' } })
    const login = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'notify-admin@example.com',
      password: 'secret12',
    })
    adminToken = login.body.data.tokens.accessToken
  })

  afterAll(async () => {
    await disconnectDb()
    await mongo.stop()
  })

  it('enqueues, lists, drains, and marks notifications read', async () => {
    await enqueueNotification({
      userId,
      templateKey: 'test.hello',
      title: 'Hello',
      body: 'Test body',
    })

    const list = await request(app)
      .get(`${env.API_PREFIX}/notifications`)
      .set('Authorization', `Bearer ${token}`)
    expect(list.status).toBe(200)
    expect(list.body.data.length).toBeGreaterThan(0)
    expect(list.body.data[0].deliveryStatus).toBe('queued')

    const drain = await request(app)
      .post(`${env.API_PREFIX}/notifications/admin/drain`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(drain.status).toBe(200)
    expect(drain.body.data.result?.sent ?? drain.body.data.sent).toBeGreaterThanOrEqual(1)

    const after = await Notification.find({ userId })
    expect(after.every((n) => n.deliveryStatus === 'sent' || n.deliveryStatus === 'skipped')).toBe(
      true,
    )

    const read = await request(app)
      .post(`${env.API_PREFIX}/notifications/${list.body.data[0].id}/read`)
      .set('Authorization', `Bearer ${token}`)
    expect(read.status).toBe(200)
    expect(read.body.data.readAt).toBeTruthy()
  })

  it('respects muted preferences with skipped delivery', async () => {
    await request(app)
      .put(`${env.API_PREFIX}/notifications/preferences`)
      .set('Authorization', `Bearer ${token}`)
      .send({ mutedTemplateKeys: ['muted.event'] })

    const skipped = await enqueueNotification({
      userId,
      templateKey: 'muted.event',
      title: 'Muted',
      body: 'Should skip',
    })
    expect(skipped.deliveryStatus).toBe('skipped')
  })

  it('sendReminders job enqueues for upcoming bookings tomorrow', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const date = tomorrow.toISOString().slice(0, 10)

    await Booking.create({
      accountUserId: userId,
      patientProfileId: userId,
      kind: 'doctor_home',
      status: 'Upcoming',
      serviceTitle: 'Reminder visit',
      patientName: 'Notify User',
      pricePaise: 100,
      currency: 'INR',
      scheduledDate: date,
      scheduledSlotStart: '10:00',
      scheduledSlotEnd: '10:15',
      slotKey: `doctor_home:none:${date}:10:00-10:15-test`,
      mode: 'home',
      timeline: [],
    })

    const result = await runSendRemindersJob()
    expect(result.ran).toBe(true)
    expect(result.result?.enqueued).toBeGreaterThanOrEqual(1)

    const reminder = await Notification.findOne({
      userId,
      templateKey: 'booking.reminder',
    })
    expect(reminder).toBeTruthy()
  })
})

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { seedCatalog } from '../src/modules/catalog/catalog.service.js'
import { User } from '../src/modules/auth/user.model.js'
import { Professional } from '../src/modules/catalog/professional.model.js'

describe('Phase 5 reviews, refunds, catalog admin', () => {
  let mongo: MongoMemoryServer
  const app = createApp()
  let patientToken = ''
  let adminToken = ''
  let patientProfileId = ''
  let bookingId = ''
  let paymentId = ''

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
    await seedCatalog({ force: true })

    const patient = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Reviewer',
      email: 'reviewer@example.com',
      password: 'secret12',
    })
    patientToken = patient.body.data.tokens.accessToken
    const patients = await request(app)
      .get(`${env.API_PREFIX}/users/me/patients`)
      .set('Authorization', `Bearer ${patientToken}`)
    patientProfileId = patients.body.data[0].id

    const admin = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Refund Admin',
      email: 'refund-admin@example.com',
      password: 'secret12',
    })
    await User.findByIdAndUpdate(admin.body.data.user.id, { $set: { role: 'admin' } })
    const adminLogin = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'refund-admin@example.com',
      password: 'secret12',
    })
    adminToken = adminLogin.body.data.tokens.accessToken

    const now = new Date()
    const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
    while (dt.getUTCDay() !== 1) dt.setUTCDate(dt.getUTCDate() + 1)
    const scheduledDate = dt.toISOString().slice(0, 10)

    const booking = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${patientToken}`)
      .set('Idempotency-Key', 'p5-book-1')
      .send({
        kind: 'doctor_home',
        professionalId: 'rajesh',
        patientProfileId,
        scheduledDate,
        scheduledSlotStart: '09:00',
        scheduledSlotEnd: '09:15',
        mode: 'home',
        serviceTitle: 'Home visit',
      })
    bookingId = booking.body.data.id

    const intent = await request(app)
      .post(`${env.API_PREFIX}/payments/intent`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ targetType: 'booking', targetId: bookingId })
    paymentId = intent.body.data.id
    await request(app)
      .post(`${env.API_PREFIX}/payments/confirm`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ paymentId })
  })

  afterAll(async () => {
    await disconnectDb()
    await mongo.stop()
  })

  it('rejects review before completion; publishes review and updates aggregates', async () => {
    const early = await request(app)
      .post(`${env.API_PREFIX}/bookings/${bookingId}/review`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ rating: 5, comment: 'Great care' })
    expect(early.status).toBe(409)

    const complete = await request(app)
      .post(`${env.API_PREFIX}/admin/catalog/bookings/${bookingId}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(complete.status).toBe(200)

    const review = await request(app)
      .post(`${env.API_PREFIX}/bookings/${bookingId}/review`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ rating: 5, comment: 'Great care' })
    expect(review.status).toBe(201)
    expect(review.body.data.moderationStatus).toBe('pending')

    const duplicate = await request(app)
      .post(`${env.API_PREFIX}/bookings/${bookingId}/review`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ rating: 4 })
    expect(duplicate.status).toBe(409)

    const moderate = await request(app)
      .post(`${env.API_PREFIX}/admin/reviews/${review.body.data.id}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ moderationStatus: 'published' })
    expect(moderate.status).toBe(200)

    const published = await request(app).get(
      `${env.API_PREFIX}/catalog/professionals/rajesh/reviews`,
    )
    expect(published.status).toBe(200)
    expect(published.body.data.length).toBe(1)

    const pro = await Professional.findById('rajesh')
    expect(pro?.reviewCount).toBeGreaterThanOrEqual(1)
  })

  it('admin authorizes refund without implying booking cancel', async () => {
    const refund = await request(app)
      .post(`${env.API_PREFIX}/admin/refunds`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', 'refund-1')
      .send({
        paymentId,
        amountPaise: 79900,
        reason: 'goodwill',
      })
    expect(refund.status).toBe(201)
    expect(refund.body.data.status).toBe('succeeded')

    const booking = await request(app)
      .get(`${env.API_PREFIX}/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${patientToken}`)
    expect(booking.body.data.status).toBe('Completed')
  })

  it('admin can edit catalog priceStatus', async () => {
    const res = await request(app)
      .patch(`${env.API_PREFIX}/admin/catalog/services/doctors`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ priceStatus: 'confirmed', pricePaise: 89900 })
    expect(res.status).toBe(200)
    expect(res.body.data.priceStatus).toBe('confirmed')
  })
})

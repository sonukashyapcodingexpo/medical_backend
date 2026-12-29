import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { seedCatalog } from '../src/modules/catalog/catalog.service.js'
import { User } from '../src/modules/auth/user.model.js'
import { Booking } from '../src/modules/bookings/booking.model.js'
import { expireReservations } from '../src/modules/bookings/booking.service.js'

function nextWeekdayIso(targetDay: number, offsetWeeks = 0): string {
  const now = new Date()
  const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  while (dt.getUTCDay() !== targetDay) dt.setUTCDate(dt.getUTCDate() + 1)
  dt.setUTCDate(dt.getUTCDate() + offsetWeeks * 7)
  return dt.toISOString().slice(0, 10)
}

async function registerPatient(app: ReturnType<typeof createApp>, email: string) {
  const res = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
    name: 'Test Patient',
    email,
    password: 'secret12',
  })
  expect(res.status).toBe(201)
  const token = res.body.data.tokens.accessToken as string

  const patients = await request(app)
    .get(`${env.API_PREFIX}/users/me/patients`)
    .set('Authorization', `Bearer ${token}`)
  expect(patients.status).toBe(200)
  const patientProfileId = patients.body.data[0].id as string
  return { token, patientProfileId }
}

describe('Phase 2 bookings + payments + assignment', () => {
  let mongo: MongoMemoryServer
  const app = createApp()

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
    await seedCatalog({ force: true })
    await Booking.syncIndexes()
  })

  afterAll(async () => {
    await disconnectDb()
    await mongo.stop()
  })

  it('creates a reservation with Idempotency-Key and blocks double-book', async () => {
    const { token, patientProfileId } = await registerPatient(app, 'book1@example.com')
    const mon = nextWeekdayIso(1)
    const payload = {
      kind: 'doctor_home',
      professionalId: 'rajesh',
      patientProfileId,
      scheduledDate: mon,
      scheduledSlotStart: '09:00',
      scheduledSlotEnd: '09:15',
      mode: 'home',
      serviceTitle: 'Home visit · Dr. Rajesh Sharma',
    }

    const first = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-book-1')
      .send(payload)

    expect(first.status).toBe(201)
    expect(first.body.data.status).toBe('PendingPayment')
    expect(first.body.data.slotKey).toBe(`doctor_home:rajesh:${mon}:09:00-09:15`)
    expect(first.body.data.pricePaise).toBe(79900)
    expect(first.body.data.reservationExpiresAt).toBeTruthy()

    const replay = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-book-1')
      .send(payload)
    expect(replay.status).toBe(201)
    expect(replay.body.data.id).toBe(first.body.data.id)

    const clash = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-book-2')
      .send(payload)
    expect(clash.status).toBe(409)
    expect(clash.body.code).toBe('SLOT_TAKEN')
  })

  it('confirms mock payment and moves booking to Upcoming', async () => {
    const { token, patientProfileId } = await registerPatient(app, 'book2@example.com')
    const created = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-pay-1')
      .send({
        kind: 'video_consult',
        professionalId: 'priya',
        patientProfileId,
        scheduledDate: nextWeekdayIso(2),
        scheduledSlotStart: '10:00',
        scheduledSlotEnd: '10:15',
        mode: 'video',
        serviceTitle: 'Video consult · Dr. Priya Nair',
      })
    expect(created.status).toBe(201)
    const bookingId = created.body.data.id as string

    const intent = await request(app)
      .post(`${env.API_PREFIX}/payments/intent`)
      .set('Authorization', `Bearer ${token}`)
      .send({ targetType: 'booking', targetId: bookingId })
    expect(intent.status).toBe(201)
    expect(intent.body.data.status).toBe('created')

    const confirm = await request(app)
      .post(`${env.API_PREFIX}/payments/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'pay-confirm-1')
      .send({ paymentId: intent.body.data.id, outcome: 'success' })

    expect(confirm.status).toBe(200)
    expect(confirm.body.data.payment.status).toBe('paid')
    expect(confirm.body.data.booking.status).toBe('Upcoming')

    const detail = await request(app)
      .get(`${env.API_PREFIX}/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${token}`)
    expect(detail.body.data.status).toBe('Upcoming')
  })

  it('rejects payment after reservation expiry without reviving booking', async () => {
    const { token, patientProfileId } = await registerPatient(app, 'book3@example.com')
    const created = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-exp-1')
      .send({
        kind: 'doctor_home',
        professionalId: 'amit',
        patientProfileId,
        scheduledDate: nextWeekdayIso(1, 1),
        scheduledSlotStart: '11:00',
        scheduledSlotEnd: '11:15',
        mode: 'home',
        serviceTitle: 'Home visit · Dr. Amit Verma',
      })
    const bookingId = created.body.data.id as string

    await Booking.findByIdAndUpdate(bookingId, {
      reservationExpiresAt: new Date(Date.now() - 1000),
    })

    const intent = await request(app)
      .post(`${env.API_PREFIX}/payments/intent`)
      .set('Authorization', `Bearer ${token}`)
      .send({ targetType: 'booking', targetId: bookingId })
    expect(intent.status).toBe(409)
    expect(intent.body.code).toBe('RESERVATION_EXPIRED')

    await expireReservations()
    const expired = await Booking.findById(bookingId)
    expect(expired?.status).toBe('Expired')
  })

  it('cancels an upcoming booking and tracks timeline', async () => {
    const { token, patientProfileId } = await registerPatient(app, 'book4@example.com')
    const created = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-cancel-1')
      .send({
        kind: 'clinic_visit',
        professionalId: 'kavya',
        patientProfileId,
        scheduledDate: nextWeekdayIso(1, 2),
        scheduledSlotStart: '12:00',
        scheduledSlotEnd: '12:15',
        mode: 'clinic',
        serviceTitle: 'Clinic visit · Dr. Kavya Menon',
      })
    const bookingId = created.body.data.id as string

    const intent = await request(app)
      .post(`${env.API_PREFIX}/payments/intent`)
      .set('Authorization', `Bearer ${token}`)
      .send({ targetType: 'booking', targetId: bookingId })
    await request(app)
      .post(`${env.API_PREFIX}/payments/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ paymentId: intent.body.data.id })

    const track = await request(app)
      .get(`${env.API_PREFIX}/bookings/${bookingId}/track`)
      .set('Authorization', `Bearer ${token}`)
    expect(track.status).toBe(200)
    expect(track.body.data.steps.length).toBeGreaterThan(0)

    const cancel = await request(app)
      .post(`${env.API_PREFIX}/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Plans changed' })
    expect(cancel.status).toBe(200)
    expect(cancel.body.data.status).toBe('Cancelled')
  })

  it('admin assigns a professional to a paid booking', async () => {
    const { token, patientProfileId } = await registerPatient(app, 'book5@example.com')
    const created = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-assign-1')
      .send({
        kind: 'doctor_home',
        professionalId: 'arjun',
        patientProfileId,
        scheduledDate: nextWeekdayIso(2, 1),
        scheduledSlotStart: '12:00',
        scheduledSlotEnd: '12:15',
        mode: 'home',
        serviceTitle: 'Home visit · Dr. Arjun Mehta',
      })
    const bookingId = created.body.data.id as string
    const intent = await request(app)
      .post(`${env.API_PREFIX}/payments/intent`)
      .set('Authorization', `Bearer ${token}`)
      .send({ targetType: 'booking', targetId: bookingId })
    await request(app)
      .post(`${env.API_PREFIX}/payments/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ paymentId: intent.body.data.id })

    await User.findOneAndUpdate({ email: 'book5@example.com' }, { $set: { role: 'admin' } })
    const login = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'book5@example.com',
      password: 'secret12',
    })
    const adminToken = login.body.data.tokens.accessToken as string

    const assign = await request(app)
      .post(`${env.API_PREFIX}/admin/bookings/${bookingId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ professionalId: 'arjun' })
    expect(assign.status).toBe(200)
    expect(assign.body.data.assignment.status).toBe('assigned')
    expect(assign.body.data.booking.currentAssignmentId).toBeTruthy()
  })
})

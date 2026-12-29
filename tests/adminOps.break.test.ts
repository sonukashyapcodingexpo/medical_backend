import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { seedCatalog } from '../src/modules/catalog/catalog.service.js'
import { User } from '../src/modules/auth/user.model.js'

describe('SuperAdmin ops — break tests', () => {
  let mongo: MongoMemoryServer
  const app = createApp()
  let patientToken = ''
  let adminToken = ''
  let patientProfileId = ''
  let bookingId = ''

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
    await seedCatalog({ force: true })

    const patient = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Ops Patient',
      email: 'ops-patient@example.com',
      password: 'secret12',
    })
    patientToken = patient.body.data.tokens.accessToken
    const patients = await request(app)
      .get(`${env.API_PREFIX}/users/me/patients`)
      .set('Authorization', `Bearer ${patientToken}`)
    patientProfileId = patients.body.data[0].id

    const admin = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Ops Admin',
      email: 'ops-admin@example.com',
      password: 'secret12',
    })
    await User.findByIdAndUpdate(admin.body.data.user.id, { $set: { role: 'admin' } })
    const adminLogin = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'ops-admin@example.com',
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
      .set('Idempotency-Key', 'ops-book-1')
      .send({
        kind: 'doctor_home',
        professionalId: 'rajesh',
        patientProfileId,
        scheduledDate,
        scheduledSlotStart: '10:00',
        scheduledSlotEnd: '10:15',
        mode: 'home',
        serviceTitle: 'Home visit',
      })
    bookingId = booking.body.data.id
  })

  afterAll(async () => {
    await disconnectDb()
    await mongo.stop()
  })

  it('rejects empty discount create body', async () => {
    const res = await request(app)
      .post(`${env.API_PREFIX}/admin/discounts`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(res.status).toBeLessThan(500)
  })

  it('returns 403 for non-admin on metrics and finance', async () => {
    const metrics = await request(app)
      .get(`${env.API_PREFIX}/admin/metrics`)
      .set('Authorization', `Bearer ${patientToken}`)
    expect(metrics.status).toBe(403)

    const finance = await request(app)
      .get(`${env.API_PREFIX}/admin/finance/overview`)
      .set('Authorization', `Bearer ${patientToken}`)
    expect(finance.status).toBe(403)
  })

  it('admin cancel message is not automatic refund copy', async () => {
    const res = await request(app)
      .post(`${env.API_PREFIX}/admin/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Patient no longer needs visit' })
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('Cancelled')
    expect(String(res.body.message ?? '').toLowerCase()).not.toMatch(
      /refund (issued|processed|completed)|auto(matic)?[- ]?refund/,
    )
    const timelineNote = (res.body.data.timeline ?? [])
      .map((t: { note?: string }) => t.note ?? '')
      .join(' ')
    expect(timelineNote.toLowerCase()).toMatch(/cancel/)
    expect(timelineNote).toMatch(/cancel\s*≠\s*automatic refund|cancel !==? automatic refund/i)
  })

  it('invoices and payouts return paginated ledger collections', async () => {
    const invoices = await request(app)
      .get(`${env.API_PREFIX}/admin/finance/invoices`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(invoices.status).toBe(200)
    expect(invoices.body.data.items).toEqual([])
    expect(invoices.body.data.total).toBe(0)
    expect(invoices.body.data.page).toBe(1)

    const payouts = await request(app)
      .get(`${env.API_PREFIX}/admin/finance/payouts`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(payouts.status).toBe(200)
    expect(payouts.body.data.items).toEqual([])
    expect(payouts.body.data.total).toBe(0)
    expect(payouts.body.data.page).toBe(1)
  })
})

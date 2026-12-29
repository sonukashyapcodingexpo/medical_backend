import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { seedCatalog } from '../src/modules/catalog/catalog.service.js'
import { Booking } from '../src/modules/bookings/booking.model.js'
import { todayInKolkataIso } from '../src/modules/common/schedule.js'
import { MedicalRecordAccessLog } from '../src/modules/medical-records/medicalRecord.model.js'

describe('Phase 3 family ACL + clinical + video stub', () => {
  let mongo: MongoMemoryServer
  const app = createApp()
  let token = ''
  let holderProfileId = ''
  let familyProfileId = ''

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
    await seedCatalog({ force: true })

    const register = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Account Holder',
      email: 'clinical@example.com',
      password: 'secret12',
    })
    token = register.body.data.tokens.accessToken

    const patients = await request(app)
      .get(`${env.API_PREFIX}/users/me/patients`)
      .set('Authorization', `Bearer ${token}`)
    holderProfileId = patients.body.data[0].id

    const family = await request(app)
      .post(`${env.API_PREFIX}/users/me/patients`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Mom', relation: 'Mother', age: 62 })
    expect(family.status).toBe(201)
    familyProfileId = family.body.data.id
  })

  afterAll(async () => {
    await disconnectDb()
    await mongo.stop()
  })

  it('denies medical record read for family profile without grant', async () => {
    const created = await request(app)
      .post(`${env.API_PREFIX}/medical-records`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        patientProfileId: familyProfileId,
        type: 'allergy',
        title: 'Penicillin',
        body: 'Mild rash',
      })
    // create also requires view_records — should fail without grant
    expect(created.status).toBe(403)
    expect(created.body.code).toBe('FAMILY_PERMISSION_DENIED')
  })

  it('allows clinical access after family grant and writes access log on read', async () => {
    const grant = await request(app)
      .put(`${env.API_PREFIX}/users/me/patients/${familyProfileId}/access`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        permissions: ['view_records', 'view_prescriptions', 'view_reports', 'book'],
      })
    expect(grant.status).toBe(200)

    const created = await request(app)
      .post(`${env.API_PREFIX}/medical-records`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        patientProfileId: familyProfileId,
        type: 'condition',
        title: 'Hypertension',
        body: 'Managed with lifestyle',
      })
    expect(created.status).toBe(201)

    const detail = await request(app)
      .get(`${env.API_PREFIX}/medical-records/${created.body.data.id}`)
      .set('Authorization', `Bearer ${token}`)
    expect(detail.status).toBe(200)

    const logs = await MedicalRecordAccessLog.find({ recordId: created.body.data.id })
    expect(logs.some((l) => l.action === 'read')).toBe(true)
    expect(logs.some((l) => l.action === 'create')).toBe(true)
  })

  it('account-holder self profile can create records without explicit grant', async () => {
    const created = await request(app)
      .post(`${env.API_PREFIX}/medical-records`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        patientProfileId: holderProfileId,
        type: 'note',
        title: 'Self note',
        body: 'Account holder record',
      })
    expect(created.status).toBe(201)
  })

  it('creates prescriptions and diagnostic orders with report attach', async () => {
    const rx = await request(app)
      .post(`${env.API_PREFIX}/prescriptions`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        patientProfileId: familyProfileId,
        professionalId: 'rajesh',
        medications: [{ name: 'Amlodipine', dosage: '5mg', frequency: 'OD' }],
      })
    expect(rx.status).toBe(201)

    const listRx = await request(app)
      .get(`${env.API_PREFIX}/prescriptions`)
      .query({ patientProfileId: familyProfileId })
      .set('Authorization', `Bearer ${token}`)
    expect(listRx.status).toBe(200)
    expect(listRx.body.data.length).toBeGreaterThan(0)

    const order = await request(app)
      .post(`${env.API_PREFIX}/diagnostics/orders`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        patientProfileId: familyProfileId,
        testName: 'CBC',
        labPartner: 'Lal Path Labs',
      })
    expect(order.status).toBe(201)

    const report = await request(app)
      .post(`${env.API_PREFIX}/diagnostics/orders/${order.body.data.id}/reports`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reportStorageKey: 'private/reports/cbc-1.pdf' })
    expect(report.status).toBe(200)
    expect(report.body.data.sampleStatus).toBe('reported')
  })

  it('revokes family grant and blocks subsequent clinical reads', async () => {
    const revoke = await request(app)
      .post(`${env.API_PREFIX}/users/me/patients/${familyProfileId}/access/revoke`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
    expect(revoke.status).toBe(200)

    const list = await request(app)
      .get(`${env.API_PREFIX}/medical-records`)
      .query({ patientProfileId: familyProfileId })
      .set('Authorization', `Bearer ${token}`)
    expect(list.status).toBe(403)
  })

  it('issues a stub video join token for paid video booking', async () => {
    // Pick the next Tuesday (Asia/Kolkata) so Priya's Tue 09:00-13:00 availability always matches.
    const now = new Date()
    const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
    while (dt.getUTCDay() !== 2) dt.setUTCDate(dt.getUTCDate() + 1)
    const scheduledDate = dt.toISOString().slice(0, 10)

    const booking = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'video-1')
      .send({
        kind: 'video_consult',
        professionalId: 'priya',
        patientProfileId: holderProfileId,
        scheduledDate,
        scheduledSlotStart: '09:00',
        scheduledSlotEnd: '09:15',
        mode: 'video',
        serviceTitle: 'Video consult',
      })
    expect(booking.status).toBe(201)

    const intent = await request(app)
      .post(`${env.API_PREFIX}/payments/intent`)
      .set('Authorization', `Bearer ${token}`)
      .send({ targetType: 'booking', targetId: booking.body.data.id })
    await request(app)
      .post(`${env.API_PREFIX}/payments/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ paymentId: intent.body.data.id })

    await Booking.findByIdAndUpdate(booking.body.data.id, {
      $set: {
        scheduledDate: todayInKolkataIso(),
        scheduledSlotStart: '00:00',
        scheduledSlotEnd: '23:59',
      },
    })

    const prevAgoraId = env.AGORA_APP_ID
    const prevAgoraCert = env.AGORA_APP_CERTIFICATE
    ;(env as { AGORA_APP_ID?: string }).AGORA_APP_ID = undefined
    ;(env as { AGORA_APP_CERTIFICATE?: string }).AGORA_APP_CERTIFICATE = undefined
    let session
    try {
      session = await request(app)
        .post(`${env.API_PREFIX}/video/sessions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ bookingId: booking.body.data.id })
    } finally {
      ;(env as { AGORA_APP_ID?: string }).AGORA_APP_ID = prevAgoraId
      ;(env as { AGORA_APP_CERTIFICATE?: string }).AGORA_APP_CERTIFICATE = prevAgoraCert
    }
    expect(session.status).toBe(201)
    expect(session.body.data.provider).toBe('stub')
    expect(session.body.data.token).toBeTruthy()
  })
})

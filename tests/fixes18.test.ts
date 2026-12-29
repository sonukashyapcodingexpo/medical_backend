import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { User } from '../src/modules/auth/user.model.js'
import { Professional } from '../src/modules/catalog/professional.model.js'
import { seedCatalog } from '../src/modules/catalog/catalog.service.js'
import { runSendRemindersJob } from '../src/modules/jobs/scheduledJobs.service.js'
import { Notification } from '../src/modules/notifications/notification.model.js'
import {
  drainNotificationQueue,
  enqueueNotification,
} from '../src/modules/notifications/notification.service.js'
import { createS3PresignedUrl } from '../src/modules/storage/objectStorage.js'

function nextWeekdayIso(targetDay: number): string {
  const now = new Date()
  const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  while (dt.getUTCDay() !== targetDay) dt.setUTCDate(dt.getUTCDate() + 1)
  return dt.toISOString().slice(0, 10)
}

describe('18fix.md regression & security suite', () => {
  let mongo: MongoMemoryServer
  const app = createApp()
  let patientAToken = ''
  let patientAProfileId = ''
  let patientAId = ''
  let patientBToken = ''
  let adminToken = ''
  let prevStorageProvider = env.STORAGE_PROVIDER
  let prevEmailProvider = env.EMAIL_PROVIDER

  beforeAll(async () => {
    prevStorageProvider = env.STORAGE_PROVIDER
    prevEmailProvider = env.EMAIL_PROVIDER
    ;(env as { STORAGE_PROVIDER: string }).STORAGE_PROVIDER = 'mock'
    ;(env as { EMAIL_PROVIDER: string }).EMAIL_PROVIDER = 'mock'

    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
    await seedCatalog({ force: true })

    const regA = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Fix Patient A',
      email: 'fix-a@example.com',
      password: 'password123',
    })
    patientAToken = regA.body.data.tokens.accessToken
    patientAId = regA.body.data.user.id
    const patientsA = await request(app)
      .get(`${env.API_PREFIX}/users/me/patients`)
      .set('Authorization', `Bearer ${patientAToken}`)
    patientAProfileId = patientsA.body.data[0].id

    const regB = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Fix Patient B',
      email: 'fix-b@example.com',
      password: 'password123',
    })
    patientBToken = regB.body.data.tokens.accessToken

    const regAdmin = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Fix Admin',
      email: 'fix-admin@example.com',
      password: 'password123',
    })
    await User.findByIdAndUpdate(regAdmin.body.data.user.id, { $set: { role: 'admin' } })
    const loginAdmin = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'fix-admin@example.com',
      password: 'password123',
    })
    adminToken = loginAdmin.body.data.tokens.accessToken
  })

  afterAll(async () => {
    ;(env as { STORAGE_PROVIDER: string }).STORAGE_PROVIDER = prevStorageProvider
    ;(env as { EMAIL_PROVIDER: string }).EMAIL_PROVIDER = prevEmailProvider
    await disconnectDb()
    await mongo.stop()
  })

  it('#1 & #13 rejects arbitrary raw keys on /storage/download-url and enforces ACL on resource refs', async () => {
    const rawKeyAttempt = await request(app)
      .post(`${env.API_PREFIX}/storage/download-url`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({ key: 'applications/someone/secret.pdf' })
    expect(rawKeyAttempt.status).toBe(400)

    const uploadDesc = await request(app)
      .post(`${env.API_PREFIX}/storage/upload-url`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({ folder: 'applications', fileName: 'id.pdf', mimeType: 'application/pdf' })
    expect(uploadDesc.status).toBe(201)
    expect(uploadDesc.body.data.provider).toBe('mock')

    const parsedUpload = new URL(uploadDesc.body.data.uploadUrl)
    const putRes = await request(app)
      .put(`${parsedUpload.pathname}${parsedUpload.search}`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .set('Content-Type', 'application/pdf')
      .send(Buffer.from('%PDF-1.4 fake'))
    expect(putRes.status).toBe(200)

    // Stranger cannot upload using patient A's signed URL
    const strangerPut = await request(app)
      .put(`${parsedUpload.pathname}${parsedUpload.search}`)
      .set('Authorization', `Bearer ${patientBToken}`)
      .set('Content-Type', 'application/pdf')
      .send(Buffer.from('%PDF-1.4 evil'))
    expect(strangerPut.status).toBe(403)

    // Create application + attach document, verify stranger blocked and owner allowed
    const appRes = await request(app)
      .post(`${env.API_PREFIX}/applications`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({ role: 'nurse' })
    const appId = appRes.body.data.id
    const docRes = await request(app)
      .post(`${env.API_PREFIX}/applications/${appId}/documents`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        key: 'governmentId',
        storageKey: uploadDesc.body.data.key,
        mimeType: 'application/pdf',
        originalBytes: 13,
        storedBytes: 13,
      })
    expect(docRes.status).toBe(201)
    const docId = docRes.body.data.id

    const strangerDl = await request(app)
      .post(`${env.API_PREFIX}/storage/download-url`)
      .set('Authorization', `Bearer ${patientBToken}`)
      .send({ type: 'application_document', id: appId, documentId: docId })
    expect(strangerDl.status).toBe(403)

    const ownerDl = await request(app)
      .post(`${env.API_PREFIX}/storage/download-url`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({ type: 'application_document', id: appId, documentId: docId })
    expect(ownerDl.status).toBe(200)
    const parsedDl = new URL(ownerDl.body.data.url)
    const getRes = await request(app).get(`${parsedDl.pathname}${parsedDl.search}`)
    expect(getRes.status).toBe(200)
    expect(getRes.headers['x-content-type-options']).toBe('nosniff')
  })

  it('#13 generates spec-compliant AWS SigV4 presigned S3 URLs', () => {
    const prev = { b: env.S3_BUCKET, a: env.S3_ACCESS_KEY, s: env.S3_SECRET_KEY, r: env.S3_REGION }
    ;(env as { S3_BUCKET?: string }).S3_BUCKET = 'hh-test-bucket'
    ;(env as { S3_ACCESS_KEY?: string }).S3_ACCESS_KEY = 'AKIAIOSFODNN7EXAMPLE'
    ;(env as { S3_SECRET_KEY?: string }).S3_SECRET_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'
    ;(env as { S3_REGION?: string }).S3_REGION = 'ap-south-1'
    try {
      const url = new URL(
        createS3PresignedUrl({
          method: 'GET',
          key: 'reports/u1/doc.pdf',
          expiresInSeconds: 300,
          now: new Date('2026-12-28T10:00:00.000Z'),
        }),
      )
      expect(url.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256')
      expect(url.searchParams.get('X-Amz-Expires')).toBe('300')
      expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/)
    } finally {
      ;(env as { S3_BUCKET?: string }).S3_BUCKET = prev.b
      ;(env as { S3_ACCESS_KEY?: string }).S3_ACCESS_KEY = prev.a
      ;(env as { S3_SECRET_KEY?: string }).S3_SECRET_KEY = prev.s
      ;(env as { S3_REGION?: string }).S3_REGION = prev.r
    }
  })

  it('#2 & #3 rejects overlapping bookings across kinds, past/invalid dates, and frees slot on cancel', async () => {
    const mon = nextWeekdayIso(1) // Rajesh Mon 09:00-13:00

    const past = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .set('Idempotency-Key', 'fix-past-1')
      .send({
        kind: 'doctor_home',
        professionalId: 'rajesh',
        patientProfileId: patientAProfileId,
        scheduledDate: '2020-01-01',
        scheduledSlotStart: '10:00',
        scheduledSlotEnd: '10:30',
        mode: 'home',
        serviceTitle: 'Past visit',
      })
    expect(past.status).toBe(400)

    const impossible = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .set('Idempotency-Key', 'fix-bad-date')
      .send({
        kind: 'doctor_home',
        professionalId: 'rajesh',
        patientProfileId: patientAProfileId,
        scheduledDate: '2027-02-31',
        scheduledSlotStart: '10:00',
        scheduledSlotEnd: '10:30',
        mode: 'home',
        serviceTitle: 'Invalid date',
      })
    expect(impossible.status).toBe(400)

    const first = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .set('Idempotency-Key', 'fix-overlap-1')
      .send({
        kind: 'doctor_home',
        professionalId: 'rajesh',
        patientProfileId: patientAProfileId,
        scheduledDate: mon,
        scheduledSlotStart: '10:00',
        scheduledSlotEnd: '10:30',
        mode: 'home',
        serviceTitle: 'First visit',
      })
    expect(first.status).toBe(201)

    // Overlapping different kind WITH explicit pricePaise must STILL be rejected!
    const overlap = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .set('Idempotency-Key', 'fix-overlap-2')
      .send({
        kind: 'video_consult',
        professionalId: 'rajesh',
        patientProfileId: patientAProfileId,
        scheduledDate: mon,
        scheduledSlotStart: '10:15',
        scheduledSlotEnd: '10:45',
        mode: 'video',
        serviceTitle: 'Overlapping video',
        pricePaise: 49900,
      })
    expect(overlap.status).toBe(409)

    // Cancel frees interval so the second booking succeeds
    const cancel = await request(app)
      .post(`${env.API_PREFIX}/bookings/${first.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({ reason: 'Rescheduling' })
    expect(cancel.status).toBe(200)

    // #6 terminal booking cannot be resurrected by admin
    const revive = await request(app)
      .post(`${env.API_PREFIX}/admin/bookings/${first.body.data.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Upcoming' })
    expect(revive.status).toBe(409)

    const retry = await request(app)
      .post(`${env.API_PREFIX}/bookings`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .set('Idempotency-Key', 'fix-overlap-3')
      .send({
        kind: 'video_consult',
        professionalId: 'rajesh',
        patientProfileId: patientAProfileId,
        scheduledDate: mon,
        scheduledSlotStart: '10:15',
        scheduledSlotEnd: '10:45',
        mode: 'video',
        serviceTitle: 'Retry video after cancel',
      })
    expect(retry.status).toBe(201)
  })

  it('#7 & #17 serves GET /catalog/services/:id and escapes regex metacharacters + caps q', async () => {
    const detail = await request(app).get(`${env.API_PREFIX}/catalog/services/doctors`)
    expect(detail.status).toBe(200)
    expect(detail.body.data.id).toBe('doctors')

    const missing = await request(app).get(`${env.API_PREFIX}/catalog/services/no-such-id`)
    expect(missing.status).toBe(404)

    const tooLong = await request(app)
      .get(`${env.API_PREFIX}/catalog/services`)
      .query({ q: 'a'.repeat(120) })
    expect(tooLong.status).toBe(400)

    const regexLike = await request(app)
      .get(`${env.API_PREFIX}/catalog/services`)
      .query({ q: '.*+?^$' })
    expect(regexLike.status).toBe(200)
    expect(regexLike.body.meta.total).toBe(0)
  })

  it('#4 & #5 approval leaves profile unpublished; portal writes canonical catalog schedule', async () => {
    const applicant = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'New Nurse',
      email: 'new-nurse@example.com',
      password: 'password123',
    })
    const applicantToken = applicant.body.data.tokens.accessToken
    const draft = await request(app)
      .post(`${env.API_PREFIX}/applications`)
      .set('Authorization', `Bearer ${applicantToken}`)
      .send({ role: 'nurse' })
    const appId = draft.body.data.id
    await request(app)
      .patch(`${env.API_PREFIX}/applications/${appId}`)
      .set('Authorization', `Bearer ${applicantToken}`)
      .send({ steps: { fullName: 'Nurse Meera', primaryQualification: 'BSc Nursing' } })
    await request(app)
      .post(`${env.API_PREFIX}/applications/${appId}/submit`)
      .set('Authorization', `Bearer ${applicantToken}`)
    const approve = await request(app)
      .post(`${env.API_PREFIX}/admin/applications/${appId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
    expect(approve.status).toBe(200)
    const proId = approve.body.data.professionalPublicId
    const proDoc = await Professional.findById(proId)
    expect(proDoc?.active).toBe(false)
    expect(proDoc?.isAvailable).toBe(false)
    expect(proDoc?.modes).toEqual([])

    // Portal rejects overlapping schedule & syncs valid schedule to canonical Professional.availability
    const relogin = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'new-nurse@example.com',
      password: 'password123',
    })
    const proToken = relogin.body.data.tokens.accessToken
    const badOverlap = await request(app)
      .put(`${env.API_PREFIX}/professional/me/availability`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        slots: [
          { dayOfWeek: 1, startTime: '09:00', endTime: '12:00' },
          { dayOfWeek: 1, startTime: '11:00', endTime: '14:00' },
        ],
      })
    expect(badOverlap.status).toBe(400)

    const goodSave = await request(app)
      .put(`${env.API_PREFIX}/professional/me/availability`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        slots: [{ dayOfWeek: 1, startTime: '09:00', endTime: '13:00', isAvailable: true }],
      })
    expect(goodSave.status).toBe(200)
    const refreshed = await Professional.findById(proId)
    expect(refreshed?.availability?.[0]).toMatchObject({
      day: 'Mon',
      from: '09:00',
      to: '13:00',
    })
  })

  it('#11 & #12 unconfigured email is marked skipped (never sent); reminders deduplicate', async () => {
    const enq = await enqueueNotification({
      userId: patientAId,
      channel: 'email',
      templateKey: 'test.email',
      title: 'Hello',
      body: 'World',
    })
    expect(enq.deliveryStatus).toBe('queued')
    const drained = await drainNotificationQueue(20)
    expect(drained.ran).toBe(true)
    const saved = await Notification.findById(enq.id)
    expect(saved?.deliveryStatus).toBe('skipped')

    const run1 = await runSendRemindersJob(new Date())
    const run2 = await runSendRemindersJob(new Date())
    expect(run1.ran).toBe(true)
    expect(run2.ran).toBe(true)
    if (run2.ran) {
      expect(run2.result?.enqueued).toBe(0)
    }
  })
})

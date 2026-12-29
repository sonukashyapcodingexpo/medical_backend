import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { seedCatalog } from '../src/modules/catalog/catalog.service.js'
import { User } from '../src/modules/auth/user.model.js'
import { AuditLog } from '../src/modules/admin/auditLog.model.js'

describe('Phase 4 applications + portal', () => {
  let mongo: MongoMemoryServer
  const app = createApp()
  let applicantToken = ''
  let adminToken = ''
  let applicationId = ''
  let applicantUserId = ''

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
    await seedCatalog({ force: true })

    const applicant = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Dr Applicant',
      email: 'applicant@example.com',
      password: 'secret12',
    })
    applicantToken = applicant.body.data.tokens.accessToken
    applicantUserId = applicant.body.data.user.id

    const admin = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Admin Ops',
      email: 'ops-admin@example.com',
      password: 'secret12',
    })
    await User.findByIdAndUpdate(admin.body.data.user.id, { $set: { role: 'admin' } })
    const adminLogin = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'ops-admin@example.com',
      password: 'secret12',
    })
    adminToken = adminLogin.body.data.tokens.accessToken
  })

  afterAll(async () => {
    await disconnectDb()
    await mongo.stop()
  })

  it('creates draft, updates steps, uploads document metadata, submits', async () => {
    const draft = await request(app)
      .post(`${env.API_PREFIX}/applications`)
      .set('Authorization', `Bearer ${applicantToken}`)
      .send({ role: 'doctor' })
    expect(draft.status).toBe(201)
    expect(draft.body.data.status).toBe('draft')
    applicationId = draft.body.data.id

    const patch = await request(app)
      .patch(`${env.API_PREFIX}/applications/${applicationId}`)
      .set('Authorization', `Bearer ${applicantToken}`)
      .send({
        steps: {
          personal: { fullName: 'Dr Applicant', city: 'Noida' },
          qualifications: { degree: 'MBBS' },
        },
      })
    expect(patch.status).toBe(200)
    expect(patch.body.data.steps.personal.fullName).toBe('Dr Applicant')

    const doc = await request(app)
      .post(`${env.API_PREFIX}/applications/${applicationId}/documents`)
      .set('Authorization', `Bearer ${applicantToken}`)
      .send({
        key: 'medical_registration',
        storageKey: 'private/apps/reg-1.pdf',
        mimeType: 'application/pdf',
        originalBytes: 120000,
        storedBytes: 100000,
      })
    expect(doc.status).toBe(201)

    const submit = await request(app)
      .post(`${env.API_PREFIX}/applications/${applicationId}/submit`)
      .set('Authorization', `Bearer ${applicantToken}`)
    expect(submit.status).toBe(200)
    expect(submit.body.data.status).toBe('submitted')
  })

  it('admin asks more info then approves and links catalog professional', async () => {
    const ask = await request(app)
      .post(`${env.API_PREFIX}/admin/applications/${applicationId}/ask-more`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ message: 'Please upload council certificate clearly' })
    expect(ask.status).toBe(200)
    expect(ask.body.data.status).toBe('more_info_required')

    await request(app)
      .post(`${env.API_PREFIX}/applications/${applicationId}/submit`)
      .set('Authorization', `Bearer ${applicantToken}`)

    const approve = await request(app)
      .post(`${env.API_PREFIX}/admin/applications/${applicationId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ professionalPublicId: 'neha' })
    expect(approve.status).toBe(200)
    expect(approve.body.data.status).toBe('approved')
    expect(approve.body.data.professionalPublicId).toBe('neha')

    const audits = await AuditLog.find({ action: 'application.approved' })
    expect(audits.length).toBeGreaterThan(0)
  })

  it('approve without professionalPublicId auto-creates catalog professional', async () => {
    const applicant = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Auto Join Pro',
      email: 'auto-join@example.com',
      password: 'secret12',
    })
    const token = applicant.body.data.tokens.accessToken as string

    const draft = await request(app)
      .post(`${env.API_PREFIX}/applications`)
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'nurse' })
    const appId = draft.body.data.id as string

    await request(app)
      .patch(`${env.API_PREFIX}/applications/${appId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        steps: {
          fullName: 'Auto Join Nurse',
          specialty: 'Home nursing',
          serviceAreas: ['Noida', 'Ghaziabad'],
        },
      })

    await request(app)
      .post(`${env.API_PREFIX}/applications/${appId}/documents`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        key: 'profilePhoto',
        storageKey: 'private/apps/photo-1.jpg',
        mimeType: 'image/jpeg',
        originalBytes: 80000,
        storedBytes: 40000,
      })

    await request(app)
      .post(`${env.API_PREFIX}/applications/${appId}/submit`)
      .set('Authorization', `Bearer ${token}`)

    const adminList = await request(app)
      .get(`${env.API_PREFIX}/admin/applications`)
      .set('Authorization', `Bearer ${adminToken}`)
    expect(adminList.status).toBe(200)
    const listed = (adminList.body.data as Array<Record<string, unknown>>).find(
      (row) => row.id === appId,
    )
    expect(listed).toBeTruthy()
    expect(Array.isArray(listed?.documents)).toBe(true)
    expect((listed?.documents as unknown[]).length).toBeGreaterThan(0)

    const approve = await request(app)
      .post(`${env.API_PREFIX}/admin/applications/${appId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
    expect(approve.status).toBe(200)
    expect(approve.body.data.status).toBe('approved')
    expect(approve.body.data.professionalPublicId).toBe(`join_${appId}`)

    const login = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'auto-join@example.com',
      password: 'secret12',
    })
    expect(login.body.data.user.role).toBe('professional')
  })

  it('portal me works only when approved + active; restrict blocks portal', async () => {
    const login = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'applicant@example.com',
      password: 'secret12',
    })
    const proToken = login.body.data.tokens.accessToken as string
    expect(login.body.data.user.role).toBe('professional')

    const me = await request(app)
      .get(`${env.API_PREFIX}/professional/me`)
      .set('Authorization', `Bearer ${proToken}`)
    expect(me.status).toBe(200)
    expect(me.body.data.operationalState).toBe('active')
    expect(me.body.data.earnings.simulated).toBe(false)

    const restrict = await request(app)
      .post(`${env.API_PREFIX}/admin/professionals/${applicantUserId}/operational-state`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ operationalState: 'temporarily_restricted' })
    expect(restrict.status).toBe(200)

    const blocked = await request(app)
      .get(`${env.API_PREFIX}/professional/me`)
      .set('Authorization', `Bearer ${proToken}`)
    expect(blocked.status).toBe(403)
    expect(blocked.body.code).toBe('PORTAL_INACTIVE')
  })
})

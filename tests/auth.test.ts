import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { hashToken } from '../src/modules/auth/token.service.js'
import { User } from '../src/modules/auth/user.model.js'
import { env } from '../src/config/env.js'

describe('Phase 1 auth', () => {
  let mongo: MongoMemoryServer
  const app = createApp()

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
    await User.syncIndexes()
  })

  afterAll(async () => {
    await disconnectDb()
    await mongo.stop()
  })

  it('registers, returns access token, and serves /me', async () => {
    const register = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Alex Morgan',
      email: 'alex@example.com',
      password: 'secret12',
    })

    expect(register.status).toBe(201)
    expect(register.body.success).toBe(true)
    expect(register.body.data.user.email).toBe('alex@example.com')
    expect(register.body.data.user.role).toBe('patient')
    expect(register.body.data.tokens.accessToken).toBeTruthy()
    expect(register.headers['set-cookie']?.join(';')).toContain(env.REFRESH_COOKIE_NAME)

    const me = await request(app)
      .get(`${env.API_PREFIX}/auth/me`)
      .set('Authorization', `Bearer ${register.body.data.tokens.accessToken}`)

    expect(me.status).toBe(200)
    expect(me.body.data.user.name).toBe('Alex Morgan')
  })

  it('rejects duplicate email', async () => {
    const res = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Alex Two',
      email: 'alex@example.com',
      password: 'secret12',
    })
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('EMAIL_TAKEN')
  })

  it('logs in and refreshes via cookie', async () => {
    const login = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'alex@example.com',
      password: 'secret12',
    })
    expect(login.status).toBe(200)

    const cookie = login.headers['set-cookie']
    expect(cookie).toBeTruthy()

    const refresh = await request(app)
      .post(`${env.API_PREFIX}/auth/refresh`)
      .set('Cookie', cookie!)
      .send({})

    expect(refresh.status).toBe(200)
    expect(refresh.body.data.tokens.accessToken).toBeTruthy()
  })

  it('rejects invalid login', async () => {
    const res = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'alex@example.com',
      password: 'wrong-password',
    })
    expect(res.status).toBe(401)
    expect(res.body.code).toBe('INVALID_CREDENTIALS')
  })

  it('requires auth for /me', async () => {
    const res = await request(app).get(`${env.API_PREFIX}/auth/me`)
    expect(res.status).toBe(401)
  })

  it('forgot + reset updates password', async () => {
    const forgot = await request(app)
      .post(`${env.API_PREFIX}/auth/forgot`)
      .send({ email: 'alex@example.com' })
    expect(forgot.status).toBe(200)

    const user = await User.findOne({ email: 'alex@example.com' }).select(
      '+passwordResetTokenHash +passwordResetExpiresAt',
    )
    expect(user?.passwordResetTokenHash).toBeTruthy()

    // Recover raw token is not stored; issue a known token for the test.
    const raw = 'test-reset-token-value'
    user!.passwordResetTokenHash = hashToken(raw)
    user!.passwordResetExpiresAt = new Date(Date.now() + 60_000)
    await user!.save()

    const reset = await request(app).post(`${env.API_PREFIX}/auth/reset`).send({
      token: raw,
      password: 'newsecret',
    })
    expect(reset.status).toBe(200)

    const loginOld = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'alex@example.com',
      password: 'secret12',
    })
    expect(loginOld.status).toBe(401)

    const loginNew = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'alex@example.com',
      password: 'newsecret',
    })
    expect(loginNew.status).toBe(200)
  })

  it('logout revokes refresh cookie session', async () => {
    const login = await request(app).post(`${env.API_PREFIX}/auth/login`).send({
      email: 'alex@example.com',
      password: 'newsecret',
    })
    const cookie = login.headers['set-cookie']

    const logout = await request(app)
      .post(`${env.API_PREFIX}/auth/logout`)
      .set('Cookie', cookie!)
      .send({})
    expect(logout.status).toBe(200)

    const refresh = await request(app)
      .post(`${env.API_PREFIX}/auth/refresh`)
      .set('Cookie', cookie!)
      .send({})
    expect(refresh.status).toBe(401)
  })
})

import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { forgotPassword } from '../src/modules/auth/auth.service.js'
import {
  computePhonePeChecksum,
  createPhonePePayment,
  verifyPhonePeChecksum,
} from '../src/modules/payments/providers/paymentProvider.js'

describe('PhonePe PG v1, Resend email & system integrations', () => {
  let mongo: MongoMemoryServer
  const app = createApp()

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
  })

  afterAll(async () => {
    vi.restoreAllMocks()
    await disconnectDb()
    await mongo.stop()
  })

  it('GET /api/v1/system/integrations returns booleans only and never leaks secrets', async () => {
    const prevPay = env.PAYMENT_PROVIDER
    const prevMid = env.PHONEPE_MERCHANT_ID
    const prevSalt = env.PHONEPE_SALT_KEY
    const prevResend = env.RESEND_API_KEY
    const prevEmailProv = env.EMAIL_PROVIDER

    env.PAYMENT_PROVIDER = 'phonepe'
    env.PHONEPE_MERCHANT_ID = undefined
    env.PHONEPE_SALT_KEY = undefined
    env.EMAIL_PROVIDER = 'resend'
    env.RESEND_API_KEY = undefined

    try {
      const res = await request(app).get('/api/v1/system/integrations')
      expect(res.status).toBe(200)
      expect(res.body.data.payments.provider).toBe('phonepe')
      expect(res.body.data.payments.configured).toBe(false)
      expect(res.body.data.payments.missingKeys).toContain('PHONEPE_MERCHANT_ID')
      expect(res.body.data.email.provider).toBe('resend')
      expect(res.body.data.email.configured).toBe(false)
      expect(JSON.stringify(res.body)).not.toContain('SALT_KEY=')
    } finally {
      env.PAYMENT_PROVIDER = prevPay
      env.PHONEPE_MERCHANT_ID = prevMid
      env.PHONEPE_SALT_KEY = prevSalt
      env.RESEND_API_KEY = prevResend
      env.EMAIL_PROVIDER = prevEmailProv
    }
  })

  it('computes and verifies PhonePe PG v1 plain SHA-256 checksums', () => {
    const prevSalt = env.PHONEPE_SALT_KEY
    const prevIdx = env.PHONEPE_SALT_INDEX
    env.PHONEPE_SALT_KEY = 'test-salt-secret'
    env.PHONEPE_SALT_INDEX = '2'
    try {
      const b64 = Buffer.from(JSON.stringify({ ok: true })).toString('base64')
      const expected =
        createHash('sha256').update(`${b64}/pg/v1/paytest-salt-secret`).digest('hex') + '###2'
      expect(computePhonePeChecksum(b64, '/pg/v1/pay', 'test-salt-secret', '2')).toBe(expected)
      expect(verifyPhonePeChecksum(b64, '/pg/v1/pay', expected)).toBe(true)
      expect(verifyPhonePeChecksum(b64, '/pg/v1/pay', expected.replace('###2', '###1'))).toBe(false)
    } finally {
      env.PHONEPE_SALT_KEY = prevSalt
      env.PHONEPE_SALT_INDEX = prevIdx
    }
  })

  it('throws 503 when PhonePe keys are missing and calls /pg/v1/pay when configured', async () => {
    const prevMid = env.PHONEPE_MERCHANT_ID
    const prevSalt = env.PHONEPE_SALT_KEY
    const prevIdx = env.PHONEPE_SALT_INDEX
    const prevBase = env.PHONEPE_BASE_URL

    env.PHONEPE_MERCHANT_ID = undefined
    env.PHONEPE_SALT_KEY = undefined
    await expect(
      createPhonePePayment({
        amountPaise: 50000,
        paymentId: 'pay123',
        targetId: 'bk123',
        accountUserId: 'usr123',
      }),
    ).rejects.toMatchObject({ statusCode: 503, code: 'PAYMENT_NOT_CONFIGURED' })

    env.PHONEPE_MERCHANT_ID = 'MIDTEST'
    env.PHONEPE_SALT_KEY = 'salt123'
    env.PHONEPE_SALT_INDEX = '1'
    env.PHONEPE_BASE_URL = 'https://api-preprod.phonepe.com/apis/pg-sandbox'

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          code: 'PAYMENT_INITIATED',
          data: {
            merchantTransactionId: 'HHpay123',
            instrumentResponse: {
              redirectInfo: { url: 'https://mercury-uat.phonepe.com/transact/test' },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    try {
      const result = await createPhonePePayment({
        amountPaise: 50000,
        paymentId: 'pay123',
        targetId: 'bk123',
        accountUserId: 'usr123',
      })
      expect(result.provider).toBe('phonepe')
      expect(result.clientPayload.redirectUrl).toBe(
        'https://mercury-uat.phonepe.com/transact/test',
      )
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [calledUrl, init] = fetchMock.mock.calls[0]!
      expect(String(calledUrl)).toBe(
        'https://api-preprod.phonepe.com/apis/pg-sandbox/pg/v1/pay',
      )
      expect((init?.headers as Record<string, string>)['X-VERIFY']).toMatch(/^[a-f0-9]{64}###1$/)
    } finally {
      fetchMock.mockRestore()
      env.PHONEPE_MERCHANT_ID = prevMid
      env.PHONEPE_SALT_KEY = prevSalt
      env.PHONEPE_SALT_INDEX = prevIdx
      env.PHONEPE_BASE_URL = prevBase
    }
  })

  it('rejects tampered PhonePe webhook checksums with 401', async () => {
    const prevSalt = env.PHONEPE_SALT_KEY
    env.PHONEPE_SALT_KEY = 'salt123'
    try {
      const b64 = Buffer.from(
        JSON.stringify({ data: { merchantTransactionId: 'HHabc' } }),
      ).toString('base64')
      const res = await request(app)
        .post('/api/v1/payments/webhooks/phonepe')
        .set('X-VERIFY', 'bad-checksum###1')
        .send({ response: b64 })
      expect(res.status).toBe(401)
    } finally {
      env.PHONEPE_SALT_KEY = prevSalt
    }
  })

  it('forgotPassword calls Resend when RESEND_API_KEY is set and reports unconfigured honestly', async () => {
    const prevEmailProv = env.EMAIL_PROVIDER
    const prevKey = env.RESEND_API_KEY

    await request(app).post('/api/v1/auth/register').send({
      name: 'Reset Test User',
      email: 'reset-int@example.com',
      password: 'Password123!',
    })

    env.EMAIL_PROVIDER = 'resend'
    env.RESEND_API_KEY = undefined
    try {
      const uncfg = await forgotPassword('reset-int@example.com')
      expect(uncfg.emailConfigured).toBe(false)

      env.RESEND_API_KEY = 're_test_123456'
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'email_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      const cfg = await forgotPassword('reset-int@example.com', { audience: 'patient' })
      expect(cfg.emailConfigured).toBe(true)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, init] = fetchMock.mock.calls[0]!
      expect(String(url)).toBe('https://api.resend.com/emails')
      expect(String(init?.body)).toContain('/reset-password?token=')
      fetchMock.mockRestore()
    } finally {
      env.EMAIL_PROVIDER = prevEmailProv
      env.RESEND_API_KEY = prevKey
    }
  })
})

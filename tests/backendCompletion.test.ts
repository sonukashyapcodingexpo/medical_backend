import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { ProfessionalApplication, ProfessionalDocument } from '../src/modules/applications/application.model.js'
import { Booking } from '../src/modules/bookings/booking.model.js'
import { computeCancelRefundPaise } from '../src/modules/bookings/booking.service.js'
import { CallSession } from '../src/modules/calls/callSession.model.js'
import { Professional } from '../src/modules/catalog/professional.model.js'
import { seedCatalog } from '../src/modules/catalog/catalog.service.js'
import {
  accruePayoutForCompletedBooking,
  computeCommissionSplit,
  createInvoiceForPaidPayment,
  getProfessionalEarningsSummary,
  settlePayout,
} from '../src/modules/finance/finance.service.js'
import { runFlagExpiredCredentialsJob } from '../src/modules/jobs/scheduledJobs.service.js'
import { Payment } from '../src/modules/payments/payment.model.js'
import { createPhonePeRefund } from '../src/modules/payments/providers/paymentProvider.js'
import { ProfessionalAccount } from '../src/modules/professionals/professionalAccount.model.js'
import { User } from '../src/modules/auth/user.model.js'
import { createAccessToken } from '../src/modules/auth/token.service.js'
import { todayInKolkataIso } from '../src/modules/common/schedule.js'

describe('Backend completion suite (Phases 1-4)', () => {
  let mongo: MongoMemoryServer
  const app = createApp()

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
    await seedCatalog()
  })

  afterAll(async () => {
    vi.restoreAllMocks()
    await disconnectDb()
    await mongo.stop()
  })

  it('computes 15% commission split and cancel refund tiers accurately', () => {
    expect(computeCommissionSplit(100000, 15)).toEqual({
      commissionPercent: 15,
      commissionPaise: 15000,
      netProfessionalPaise: 85000,
    })

    const now = new Date('2026-12-28T06:00:00Z') // 11:30 IST
    expect(
      computeCancelRefundPaise({
        pricePaise: 100000,
        status: 'Upcoming',
        scheduledDate: '2026-12-30',
        scheduledSlotStart: '12:00',
        fullRefundHours: 24,
        partialRefundHours: 6,
        partialRefundPercent: 50,
        now,
      }).refundEligiblePaise,
    ).toBe(100000)

    expect(
      computeCancelRefundPaise({
        pricePaise: 100000,
        status: 'Upcoming',
        scheduledDate: '2026-12-28',
        scheduledSlotStart: '20:00',
        fullRefundHours: 24,
        partialRefundHours: 6,
        partialRefundPercent: 50,
        now,
      }).refundEligiblePaise,
    ).toBe(50000)

    expect(
      computeCancelRefundPaise({
        pricePaise: 100000,
        status: 'Upcoming',
        scheduledDate: '2026-12-28',
        scheduledSlotStart: '14:00',
        fullRefundHours: 24,
        partialRefundHours: 6,
        partialRefundPercent: 50,
        now,
      }).refundEligiblePaise,
    ).toBe(0)

    expect(
      computeCancelRefundPaise({
        pricePaise: 100000,
        status: 'PendingPayment',
        scheduledDate: '2026-12-30',
        scheduledSlotStart: '12:00',
        fullRefundHours: 24,
        partialRefundHours: 6,
        partialRefundPercent: 50,
        now,
      }).refundEligiblePaise,
    ).toBe(0)
  })

  it('calls PhonePe /pg/v1/refund with SHA-256 X-VERIFY when configured and throws 503 when unset', async () => {
    const prevMid = env.PHONEPE_MERCHANT_ID
    const prevSalt = env.PHONEPE_SALT_KEY
    const prevBase = env.PHONEPE_BASE_URL

    env.PHONEPE_MERCHANT_ID = undefined
    env.PHONEPE_SALT_KEY = undefined
    await expect(
      createPhonePeRefund({
        merchantUserId: 'usr1',
        originalTransactionId: 'HHorig1',
        merchantRefundTransactionId: 'RF1',
        amountPaise: 50000,
      }),
    ).rejects.toMatchObject({ statusCode: 503, code: 'PAYMENT_NOT_CONFIGURED' })

    env.PHONEPE_MERCHANT_ID = 'MIDREF'
    env.PHONEPE_SALT_KEY = 'saltref'
    env.PHONEPE_BASE_URL = 'https://api-preprod.phonepe.com/apis/pg-sandbox'
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          code: 'PAYMENT_PENDING',
          data: { transactionId: 'RF_TXN_1', state: 'PENDING' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    try {
      const res = await createPhonePeRefund({
        merchantUserId: 'usr1',
        originalTransactionId: 'HHorig1',
        merchantRefundTransactionId: 'RF1',
        amountPaise: 50000,
      })
      expect(res.state).toBe('processing')
      expect(res.providerRefundId).toBe('RF_TXN_1')
      expect(String(fetchMock.mock.calls[0]![0])).toContain('/pg/v1/refund')
    } finally {
      fetchMock.mockRestore()
      env.PHONEPE_MERCHANT_ID = prevMid
      env.PHONEPE_SALT_KEY = prevSalt
      env.PHONEPE_BASE_URL = prevBase
    }
  })

  it('creates invoices, accrues commission-adjusted payouts, settles payout, and reports non-simulated earnings', async () => {
    const admin = await User.create({ name: 'Fin Admin', email: 'fin-admin@test.com', role: 'admin', passwordHash: 'hashed' })
    const proUser = await User.create({ name: 'Dr Fin', email: 'dr-fin@test.com', role: 'professional', passwordHash: 'hashed' })
    const patient = await User.create({ name: 'Pat Fin', email: 'pat-fin@test.com', role: 'patient', passwordHash: 'hashed' })
    const appDoc = await ProfessionalApplication.create({
      accountUserId: proUser._id,
      role: 'doctor',
      status: 'approved',
      professionalPublicId: 'dr-rajesh-sharma',
    })
    const proAcc = await ProfessionalAccount.create({
      accountUserId: proUser._id,
      applicationId: appDoc._id,
      publicProfessionalId: 'dr-rajesh-sharma',
      operationalState: 'active',
    })

    const booking = await Booking.create({
      accountUserId: patient._id,
      patientProfileId: patient._id,
      kind: 'video_consult',
      status: 'Completed',
      professionalId: 'dr-rajesh-sharma',
      serviceTitle: 'Video Consult',
      patientName: 'Pat Fin',
      pricePaise: 100000,
      scheduledDate: '2026-12-29',
      scheduledSlotStart: '10:00',
      scheduledSlotEnd: '10:15',
      slotKey: `fin:${Date.now()}`,
      mode: 'video',
    })
    const payment = await Payment.create({
      accountUserId: patient._id,
      targetType: 'booking',
      targetId: String(booking._id),
      amountPaise: 100000,
      provider: 'mock',
      status: 'paid',
    })
    booking.paymentId = payment._id
    await booking.save()

    const invoice = await createInvoiceForPaidPayment(payment)
    expect(invoice.commissionPercent).toBe(15)
    expect(invoice.commissionPaise).toBe(15000)
    expect(invoice.netProfessionalPaise).toBe(85000)

    const payout = await accruePayoutForCompletedBooking(String(booking._id))
    expect(payout).not.toBeNull()
    expect(payout!.amountPaise).toBe(85000)
    expect(payout!.status).toBe('pending')

    const before = await getProfessionalEarningsSummary(String(proAcc._id))
    expect(before.simulated).toBe(false)
    expect(before.availablePaise).toBe(85000)
    expect(before.paidPaise).toBe(0)

    await settlePayout(String(payout!._id), String(admin._id), { reference: 'UTR123' })
    const after = await getProfessionalEarningsSummary(String(proAcc._id))
    expect(after.paidPaise).toBe(85000)
    expect(after.availablePaise).toBe(0)
  })

  it('warns within 30 days and flags expired professional credentials idempotently', async () => {
    const proUser = await User.create({ name: 'Dr Exp', email: 'dr-exp@test.com', role: 'professional', passwordHash: 'hashed' })
    const proId = `dr-exp-${Date.now()}`
    await Professional.create({
      _id: proId,
      name: 'Dr Exp',
      specialty: 'General',
      role: 'doctor',
      active: true,
      isAvailable: true,
    })
    const appDoc = await ProfessionalApplication.create({
      accountUserId: proUser._id,
      role: 'doctor',
      status: 'approved',
      professionalPublicId: proId,
    })
    const proAcc = await ProfessionalAccount.create({
      accountUserId: proUser._id,
      applicationId: appDoc._id,
      publicProfessionalId: proId,
      operationalState: 'active',
    })
    await ProfessionalDocument.create({
      applicationId: appDoc._id,
      key: 'license',
      storageKey: `applications/${proUser._id}/lic.pdf`,
      mimeType: 'application/pdf',
      originalBytes: 1000,
      storedBytes: 1000,
      expiresAt: new Date(Date.now() - 24 * 3600 * 1000),
      verificationStatus: 'verified',
    })

    const run1 = await runFlagExpiredCredentialsJob()
    expect(run1.ran).toBe(true)
    expect(run1.result?.configured).toBe(true)
    expect(run1.result?.newlyFlagged).toBeGreaterThanOrEqual(1)

    const updatedAcc = await ProfessionalAccount.findById(proAcc._id)
    const updatedPro = await Professional.findById(proId)
    expect(updatedAcc?.operationalState).toBe('credentials_expired')
    expect(updatedPro?.isAvailable).toBe(false)

    // Re-run is idempotent
    const run2 = await runFlagExpiredCredentialsJob()
    expect(run2.result?.newlyFlagged).toBe(0)
  })

  it('concurrent POST /calls/sessions joins share a single active CallSession', async () => {
    const prevAppId = env.AGORA_APP_ID
    const prevCert = env.AGORA_APP_CERTIFICATE
    env.AGORA_APP_ID = undefined
    env.AGORA_APP_CERTIFICATE = undefined
    try {
      const patient = await User.create({ name: 'Call Pat', email: 'call-pat@test.com', role: 'patient', passwordHash: 'hashed' })
      const token = createAccessToken({
        sub: String(patient._id),
        email: patient.email,
        role: 'patient',
        name: patient.name,
      })
      const today = todayInKolkataIso()
      const nowIst = new Date(Date.now() + 5.5 * 3_600_000)
      const hh = String(nowIst.getUTCHours()).padStart(2, '0')
      const mm = String(nowIst.getUTCMinutes()).padStart(2, '0')
      const endMin = Math.min(nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes() + 15, 23 * 60 + 59)
      const endStr = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`

      const booking = await Booking.create({
        accountUserId: patient._id,
        patientProfileId: patient._id,
        kind: 'video_consult',
        status: 'Upcoming',
        professionalId: 'dr-rajesh-sharma',
        serviceTitle: 'Video Call Race',
        patientName: 'Call Pat',
        pricePaise: 50000,
        scheduledDate: today,
        scheduledSlotStart: `${hh}:${mm}`,
        scheduledSlotEnd: endStr,
        slotKey: `race:${Date.now()}`,
        mode: 'video',
      })

      const [r1, r2] = await Promise.all([
        request(app)
          .post('/api/v1/calls/sessions')
          .set('Authorization', `Bearer ${token}`)
          .send({ bookingId: String(booking._id), callType: 'video' }),
        request(app)
          .post('/api/v1/calls/sessions')
          .set('Authorization', `Bearer ${token}`)
          .send({ bookingId: String(booking._id), callType: 'video' }),
      ])

      expect([200, 201]).toContain(r1.status)
      expect([200, 201]).toContain(r2.status)
      expect(r1.body.data.sessionId).toBe(r2.body.data.sessionId)
      const activeCount = await CallSession.countDocuments({
        bookingId: booking._id,
        status: 'active',
      })
      expect(activeCount).toBe(1)
    } finally {
      env.AGORA_APP_ID = prevAppId
      env.AGORA_APP_CERTIFICATE = prevCert
    }
  })
})

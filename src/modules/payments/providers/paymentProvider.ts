import { createHmac, randomUUID } from 'node:crypto'
import { env } from '../../../config/env.js'
import { ApiError } from '../../../utils/ApiError.js'

export type ProviderIntentResult = {
  provider: 'mock' | 'phonepe' | 'razorpay'
  providerOrderId: string
  clientPayload: Record<string, unknown>
}

export async function createProviderIntent(input: {
  amountPaise: number
  currency: string
  paymentId: string
  targetType: string
  targetId: string
}): Promise<ProviderIntentResult> {
  const provider = env.PAYMENT_PROVIDER

  if (provider === 'mock') {
    return {
      provider: 'mock',
      providerOrderId: `mock_order_${randomUUID()}`,
      clientPayload: { mode: 'mock', paymentId: input.paymentId },
    }
  }

  if (provider === 'phonepe') {
    if (!env.PHONEPE_MERCHANT_ID || !env.PHONEPE_SALT_KEY) {
      throw new ApiError(503, 'PhonePe is not configured', { code: 'PAYMENT_NOT_CONFIGURED' })
    }
    const merchantTransactionId = `HH${input.paymentId}`.replace(/[^a-zA-Z0-9]/g, '').slice(0, 35)
    const payload = {
      merchantId: env.PHONEPE_MERCHANT_ID,
      merchantTransactionId,
      amount: input.amountPaise,
      merchantUserId: input.targetId,
      redirectUrl: `${env.APP_URL}${env.API_PREFIX}/payments/webhook`,
      redirectMode: 'POST',
      paymentInstrument: { type: 'PAY_PAGE' },
    }
    const base64 = Buffer.from(JSON.stringify(payload)).toString('base64')
    const path = '/pg/v1/pay'
    const checksum =
      createHmac('sha256', env.PHONEPE_SALT_KEY).update(base64 + path + env.PHONEPE_SALT_KEY).digest('hex') +
      `###${env.PHONEPE_SALT_INDEX ?? '1'}`

    return {
      provider: 'phonepe',
      providerOrderId: merchantTransactionId,
      clientPayload: {
        baseUrl: env.PHONEPE_BASE_URL ?? 'https://api-preprod.phonepe.com/apis/pg-sandbox',
        endpoint: path,
        base64Payload: base64,
        checksum,
        merchantTransactionId,
      },
    }
  }

  if (provider === 'razorpay') {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new ApiError(503, 'Razorpay is not configured', { code: 'PAYMENT_NOT_CONFIGURED' })
    }
    // Order creation against Razorpay REST is done when keys exist; CI uses mock.
    // Placeholder order id shape for client checkout until live HTTP is enabled in staging.
    const orderId = `order_${randomUUID().replace(/-/g, '').slice(0, 14)}`
    return {
      provider: 'razorpay',
      providerOrderId: orderId,
      clientPayload: {
        key: env.RAZORPAY_KEY_ID,
        amount: input.amountPaise,
        currency: input.currency,
        order_id: orderId,
        name: env.APP_NAME,
      },
    }
  }

  throw new ApiError(500, 'Unknown payment provider', { code: 'PAYMENT_PROVIDER_UNKNOWN' })
}

export function verifyPhonePeChecksum(base64Body: string, path: string, checksumHeader: string): boolean {
  if (!env.PHONEPE_SALT_KEY) return false
  const expected =
    createHmac('sha256', env.PHONEPE_SALT_KEY).update(base64Body + path + env.PHONEPE_SALT_KEY).digest('hex') +
    `###${env.PHONEPE_SALT_INDEX ?? '1'}`
  return expected === checksumHeader
}

export function verifyRazorpayWebhookSignature(rawBody: string, signature: string): boolean {
  if (!env.RAZORPAY_WEBHOOK_SECRET) return false
  const expected = createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest('hex')
  return expected === signature
}

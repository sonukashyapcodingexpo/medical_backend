import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { env } from '../../../config/env.js'
import { ApiError } from '../../../utils/ApiError.js'

export type ProviderIntentResult = {
  provider: 'mock' | 'phonepe' | 'razorpay'
  providerOrderId: string
  clientPayload: Record<string, unknown>
}

export type PhonePeStatusResult = {
  state: 'paid' | 'failed' | 'pending'
  code: string
  merchantTransactionId: string
  providerTransactionId?: string
  amountPaise?: number
  raw: Record<string, unknown>
}

/** PhonePe Standard Checkout PG v1 checksum: SHA256(base64Payload + endpoint + saltKey) + "###" + saltIndex */
export function computePhonePeChecksum(
  payloadOrEmpty: string,
  endpointPath: string,
  saltKey: string,
  saltIndex = '1',
): string {
  const hash = createHash('sha256')
    .update(`${payloadOrEmpty}${endpointPath}${saltKey}`)
    .digest('hex')
  return `${hash}###${saltIndex}`
}

export function verifyPhonePeChecksum(
  base64Body: string,
  endpointOrEmpty: string,
  checksumHeader: string,
): boolean {
  if (!env.PHONEPE_SALT_KEY || !checksumHeader) return false
  const saltIndex = env.PHONEPE_SALT_INDEX ?? '1'
  const expected = computePhonePeChecksum(
    base64Body,
    endpointOrEmpty,
    env.PHONEPE_SALT_KEY,
    saltIndex,
  )
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(checksumHeader.trim(), 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

function phonePeBaseUrl(): string {
  return (
    env.PHONEPE_BASE_URL ?? 'https://api-preprod.phonepe.com/apis/pg-sandbox'
  ).replace(/\/$/, '')
}

function assertPhonePeConfigured() {
  if (!env.PHONEPE_MERCHANT_ID || !env.PHONEPE_SALT_KEY) {
    throw new ApiError(503, 'PhonePe payments are not configured yet', {
      code: 'PAYMENT_NOT_CONFIGURED',
    })
  }
}

export function buildPhonePeMerchantTransactionId(paymentId: string): string {
  return `HH${paymentId}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 35)
}

/** Initiate a PhonePe PG v1 PAY_PAGE session server-to-server and return the hosted redirect URL. */
export async function createPhonePePayment(input: {
  amountPaise: number
  paymentId: string
  targetId: string
  accountUserId: string
}): Promise<ProviderIntentResult> {
  assertPhonePeConfigured()
  const merchantTransactionId = buildPhonePeMerchantTransactionId(input.paymentId)
  const webOrigin = (env.WEB_ORIGIN || 'http://localhost:5173').replace(/\/$/, '')
  const apiBase = env.APP_URL.replace(/\/$/, '')
  const payload = {
    merchantId: env.PHONEPE_MERCHANT_ID!,
    merchantTransactionId,
    merchantUserId: `U${input.accountUserId}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 35),
    amount: input.amountPaise,
    redirectUrl: `${webOrigin}/app/payments/return?paymentId=${encodeURIComponent(input.paymentId)}`,
    redirectMode: 'REDIRECT',
    callbackUrl: `${apiBase}${env.API_PREFIX}/payments/webhooks/phonepe`,
    paymentInstrument: { type: 'PAY_PAGE' },
  }

  const base64Payload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')
  const endpointPath = '/pg/v1/pay'
  const xVerify = computePhonePeChecksum(
    base64Payload,
    endpointPath,
    env.PHONEPE_SALT_KEY!,
    env.PHONEPE_SALT_INDEX ?? '1',
  )

  const res = await fetch(`${phonePeBaseUrl()}${endpointPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-VERIFY': xVerify,
    },
    body: JSON.stringify({ request: base64Payload }),
  })

  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean
    code?: string
    message?: string
    data?: {
      merchantTransactionId?: string
      instrumentResponse?: {
        redirectInfo?: { url?: string; method?: string }
      }
    }
  }

  const redirectUrl = body?.data?.instrumentResponse?.redirectInfo?.url
  if (!res.ok || body.success === false || !redirectUrl) {
    throw new ApiError(502, body?.message || 'PhonePe payment initiation failed', {
      code: 'PHONEPE_INIT_FAILED',
    })
  }

  return {
    provider: 'phonepe',
    providerOrderId: body.data?.merchantTransactionId || merchantTransactionId,
    clientPayload: {
      mode: 'phonepe',
      merchantTransactionId: body.data?.merchantTransactionId || merchantTransactionId,
      redirectUrl,
    },
  }
}

/** Authoritative server-to-server PhonePe transaction status check. */
export async function checkPhonePeStatus(
  merchantTransactionId: string,
): Promise<PhonePeStatusResult> {
  assertPhonePeConfigured()
  const merchantId = env.PHONEPE_MERCHANT_ID!
  const endpointPath = `/pg/v1/status/${encodeURIComponent(merchantId)}/${encodeURIComponent(merchantTransactionId)}`
  const xVerify = computePhonePeChecksum(
    '',
    endpointPath,
    env.PHONEPE_SALT_KEY!,
    env.PHONEPE_SALT_INDEX ?? '1',
  )

  const res = await fetch(`${phonePeBaseUrl()}${endpointPath}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-VERIFY': xVerify,
      'X-MERCHANT-ID': merchantId,
    },
  })

  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean
    code?: string
    message?: string
    data?: {
      merchantTransactionId?: string
      transactionId?: string
      amount?: number
      state?: string
    }
  }

  const code = String(body?.code ?? '')
  const rawState = String(body?.data?.state ?? '').toUpperCase()
  const state: 'paid' | 'failed' | 'pending' =
    code === 'PAYMENT_SUCCESS' || rawState === 'COMPLETED'
      ? 'paid'
      : code === 'PAYMENT_PENDING' || rawState === 'PENDING'
        ? 'pending'
        : 'failed'

  if (!res.ok && res.status >= 500) {
    throw new ApiError(502, body?.message || 'PhonePe status check failed', {
      code: 'PHONEPE_STATUS_FAILED',
    })
  }

  return {
    state,
    code,
    merchantTransactionId: body?.data?.merchantTransactionId || merchantTransactionId,
    providerTransactionId: body?.data?.transactionId,
    amountPaise: typeof body?.data?.amount === 'number' ? body.data.amount : undefined,
    raw: body as Record<string, unknown>,
  }
}

export type PhonePeRefundResult = {
  state: 'succeeded' | 'processing' | 'failed'
  providerRefundId: string
  code: string
  message?: string
}

/** Issue a server-to-server PhonePe PG v1 refund (/pg/v1/refund). */
export async function createPhonePeRefund(input: {
  merchantUserId: string
  originalTransactionId: string
  merchantRefundTransactionId: string
  amountPaise: number
}): Promise<PhonePeRefundResult> {
  assertPhonePeConfigured()
  const apiBase = env.APP_URL.replace(/\/$/, '')
  const payload = {
    merchantId: env.PHONEPE_MERCHANT_ID!,
    merchantUserId: `U${input.merchantUserId}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 35),
    originalTransactionId: input.originalTransactionId,
    merchantTransactionId: input.merchantRefundTransactionId.slice(0, 35),
    amount: input.amountPaise,
    callbackUrl: `${apiBase}${env.API_PREFIX}/payments/webhooks/phonepe`,
  }

  const base64Payload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')
  const endpointPath = '/pg/v1/refund'
  const xVerify = computePhonePeChecksum(
    base64Payload,
    endpointPath,
    env.PHONEPE_SALT_KEY!,
    env.PHONEPE_SALT_INDEX ?? '1',
  )

  const res = await fetch(`${phonePeBaseUrl()}${endpointPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-VERIFY': xVerify,
    },
    body: JSON.stringify({ request: base64Payload }),
  })

  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean
    code?: string
    message?: string
    data?: {
      transactionId?: string
      merchantTransactionId?: string
      state?: string
    }
  }

  const code = String(body?.code ?? '')
  const rawState = String(body?.data?.state ?? '').toUpperCase()
  const providerRefundId =
    body?.data?.transactionId ||
    body?.data?.merchantTransactionId ||
    input.merchantRefundTransactionId

  if (!res.ok && res.status >= 500) {
    throw new ApiError(502, body?.message || 'PhonePe refund request failed', {
      code: 'PHONEPE_REFUND_FAILED',
    })
  }

  const state: 'succeeded' | 'processing' | 'failed' =
    code === 'PAYMENT_SUCCESS' || rawState === 'COMPLETED'
      ? 'succeeded'
      : code === 'PAYMENT_PENDING' || rawState === 'PENDING' || (res.ok && body.success)
        ? 'processing'
        : 'failed'

  return { state, providerRefundId, code, message: body?.message }
}

export async function createProviderIntent(input: {
  amountPaise: number
  currency: string
  paymentId: string
  targetType: string
  targetId: string
  accountUserId: string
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
    return createPhonePePayment({
      amountPaise: input.amountPaise,
      paymentId: input.paymentId,
      targetId: input.targetId,
      accountUserId: input.accountUserId,
    })
  }

  if (provider === 'razorpay') {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new ApiError(503, 'Razorpay is not configured', { code: 'PAYMENT_NOT_CONFIGURED' })
    }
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

export function verifyRazorpayWebhookSignature(rawBody: string, signature: string): boolean {
  if (!env.RAZORPAY_WEBHOOK_SECRET || !signature) return false
  const expected = createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest('hex')
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(signature.trim(), 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

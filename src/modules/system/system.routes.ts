import { Router } from 'express'
import { env } from '../../config/env.js'
import { successResponse } from '../../utils/ApiResponse.js'

export const systemRouter = Router()

export function getIntegrationCapabilities() {
  // Email (Resend preferred; SMTP adapter not implemented yet)
  const emailProvider =
    env.EMAIL_PROVIDER === 'mock'
      ? 'mock'
      : env.EMAIL_PROVIDER === 'resend' || (env.EMAIL_PROVIDER === 'auto' && env.RESEND_API_KEY)
        ? 'resend'
        : env.EMAIL_PROVIDER === 'smtp'
          ? 'smtp'
          : 'resend'

  const emailMissing: string[] = []
  if (emailProvider === 'resend') {
    if (!env.RESEND_API_KEY) emailMissing.push('RESEND_API_KEY')
  } else if (emailProvider === 'smtp') {
    if (!env.SMTP_URL) emailMissing.push('SMTP_URL')
  }
  const emailConfigured =
    emailProvider === 'mock'
      ? true
      : emailProvider === 'resend'
        ? Boolean(env.RESEND_API_KEY)
        : false

  // Payments (PhonePe PG v1 default target when live)
  const paymentProvider = env.PAYMENT_PROVIDER
  const paymentMissing: string[] = []
  if (paymentProvider === 'phonepe') {
    if (!env.PHONEPE_MERCHANT_ID) paymentMissing.push('PHONEPE_MERCHANT_ID')
    if (!env.PHONEPE_SALT_KEY) paymentMissing.push('PHONEPE_SALT_KEY')
    if (!env.PHONEPE_SALT_INDEX) paymentMissing.push('PHONEPE_SALT_INDEX')
  } else if (paymentProvider === 'razorpay') {
    if (!env.RAZORPAY_KEY_ID) paymentMissing.push('RAZORPAY_KEY_ID')
    if (!env.RAZORPAY_KEY_SECRET) paymentMissing.push('RAZORPAY_KEY_SECRET')
  }
  const paymentConfigured =
    paymentProvider === 'mock'
      ? true
      : paymentProvider === 'phonepe'
        ? Boolean(env.PHONEPE_MERCHANT_ID && env.PHONEPE_SALT_KEY)
        : Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET)

  // Storage (Cloudinary / S3 / mock)
  const storageConfigured =
    env.STORAGE_PROVIDER === 'mock'
      ? true
      : Boolean(
          (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) ||
            (env.S3_BUCKET && env.S3_ACCESS_KEY && env.S3_SECRET_KEY),
        )

  // Agora RTC
  const agoraConfigured = Boolean(env.AGORA_ENABLED && env.AGORA_APP_ID && env.AGORA_APP_CERTIFICATE)

  return {
    payments: {
      provider: paymentProvider,
      configured: paymentConfigured,
      ...(!env.isProd && paymentMissing.length ? { missingKeys: paymentMissing } : {}),
    },
    email: {
      provider: emailProvider,
      configured: emailConfigured,
      ...(!env.isProd && emailMissing.length ? { missingKeys: emailMissing } : {}),
    },
    storage: {
      provider: env.STORAGE_PROVIDER,
      configured: storageConfigured,
    },
    agora: {
      configured: agoraConfigured,
    },
  }
}

systemRouter.get('/integrations', (_req, res) => {
  res.status(200).json(successResponse(getIntegrationCapabilities(), 'OK'))
})

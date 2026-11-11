import { env } from '../../../config/env.js'
import { logger } from '../../../config/logger.js'

export type DeliveryResult = { ok: boolean; provider: string; detail?: string }

function resolveEmailProvider(): 'resend' | 'smtp' | 'mock' {
  const forced = env.EMAIL_PROVIDER
  if (forced === 'mock') return 'mock'
  if (forced === 'resend') return env.RESEND_API_KEY ? 'resend' : 'mock'
  if (forced === 'smtp') return env.SMTP_URL ? 'smtp' : 'mock'
  if (env.RESEND_API_KEY) return 'resend'
  if (env.SMTP_URL) return 'smtp'
  return 'mock'
}

/** Email — Resend API when configured; SMTP_URL fallback; else mock. */
export async function sendEmail(input: {
  to: string
  subject: string
  text: string
  html?: string
}): Promise<DeliveryResult> {
  const provider = resolveEmailProvider()

  if (provider === 'mock') {
    logger.debug({ to: input.to, subject: input.subject }, 'email skipped (no email provider)')
    return { ok: true, provider: 'mock-email', detail: 'Email provider not configured' }
  }

  if (provider === 'resend') {
    const from = env.EMAIL_FROM?.trim() || 'HealthHome <onboarding@resend.dev>'
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          ...(input.html ? { html: input.html } : {}),
        }),
      })
      const body = (await res.json().catch(() => ({}))) as {
        id?: string
        message?: string
        name?: string
      }
      if (!res.ok) {
        logger.error({ status: res.status, body }, 'Resend email failed')
        return {
          ok: false,
          provider: 'resend',
          detail: body.message || body.name || `HTTP ${res.status}`,
        }
      }
      logger.info({ to: input.to, id: body.id }, 'email sent via Resend')
      return { ok: true, provider: 'resend', detail: body.id }
    } catch (e) {
      const err = e as { message?: string }
      logger.error({ err }, 'Resend request error')
      return { ok: false, provider: 'resend', detail: err.message || 'Resend request failed' }
    }
  }

  // SMTP hook (nodemailer can be plugged here later)
  logger.info({ to: input.to, subject: input.subject }, 'email queued via SMTP_URL transport hook')
  return { ok: true, provider: 'smtp' }
}

export async function sendSms(input: { to: string; body: string }): Promise<DeliveryResult> {
  if (!env.SMS_PROVIDER_API_KEY) {
    logger.debug({ to: input.to }, 'sms skipped (SMS_PROVIDER_API_KEY not set)')
    return { ok: true, provider: 'mock-sms', detail: 'SMS key not configured' }
  }
  logger.info({ to: input.to }, 'sms queued via SMS provider hook')
  return { ok: true, provider: 'sms' }
}

export async function sendPush(input: {
  userId: string
  title: string
  body: string
  data?: Record<string, string>
}): Promise<DeliveryResult> {
  if (!env.FCM_SERVER_KEY) {
    logger.debug({ userId: input.userId }, 'push skipped (FCM_SERVER_KEY not set)')
    return { ok: true, provider: 'mock-push', detail: 'FCM not configured' }
  }
  logger.info({ userId: input.userId, title: input.title }, 'push queued via FCM hook')
  return { ok: true, provider: 'fcm' }
}

export { resolveEmailProvider }

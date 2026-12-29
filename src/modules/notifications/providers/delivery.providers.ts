import { env } from '../../../config/env.js'
import { logger } from '../../../config/logger.js'

export type DeliveryResult = {
  ok: boolean
  status: 'sent' | 'skipped' | 'failed'
  provider: string
  messageId?: string
  detail?: string
}

function resolveEmailProvider(): 'resend' | 'smtp' | 'mock' {
  const forced = env.EMAIL_PROVIDER
  if (forced === 'mock') return 'mock'
  if (forced === 'resend') return env.RESEND_API_KEY ? 'resend' : 'mock'
  if (forced === 'smtp') return env.SMTP_URL ? 'smtp' : 'mock'
  if (env.RESEND_API_KEY) return 'resend'
  if (env.SMTP_URL) return 'smtp'
  return 'mock'
}

/**
 * Email delivery — returns `sent` ONLY after the external provider accepts the message.
 * Unconfigured channels return `skipped` (never falsely reported as `sent`).
 */
export async function sendEmail(input: {
  to: string
  subject: string
  text: string
  html?: string
}): Promise<DeliveryResult> {
  const provider = resolveEmailProvider()

  if (provider === 'mock') {
    logger.debug({ to: input.to, subject: input.subject }, 'email skipped (no email provider)')
    return {
      ok: false,
      status: 'skipped',
      provider: 'unconfigured',
      detail: 'Email provider not configured',
    }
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
          status: 'failed',
          provider: 'resend',
          detail: body.message || body.name || `HTTP ${res.status}`,
        }
      }
      if (!body.id) {
        return {
          ok: false,
          status: 'failed',
          provider: 'resend',
          detail: 'Resend did not return a message id',
        }
      }
      logger.info({ to: input.to, id: body.id }, 'email sent via Resend')
      return { ok: true, status: 'sent', provider: 'resend', messageId: body.id, detail: body.id }
    } catch (e) {
      const err = e as { message?: string }
      logger.error({ err }, 'Resend request error')
      return {
        ok: false,
        status: 'failed',
        provider: 'resend',
        detail: err.message || 'Resend request failed',
      }
    }
  }

  // SMTP transport library is not installed yet — report skipped honestly.
  logger.warn({ to: input.to, subject: input.subject }, 'SMTP adapter not implemented; skipping email')
  return {
    ok: false,
    status: 'skipped',
    provider: 'smtp',
    detail: 'SMTP transport adapter is not implemented',
  }
}

export async function sendSms(input: { to: string; body: string }): Promise<DeliveryResult> {
  if (!env.SMS_PROVIDER_API_KEY) {
    logger.debug({ to: input.to }, 'sms skipped (SMS_PROVIDER_API_KEY not set)')
    return {
      ok: false,
      status: 'skipped',
      provider: 'unconfigured',
      detail: 'SMS provider not configured',
    }
  }
  logger.warn({ to: input.to }, 'SMS provider adapter not implemented; skipping SMS')
  return {
    ok: false,
    status: 'skipped',
    provider: 'sms',
    detail: 'SMS provider adapter is not implemented',
  }
}

export async function sendPush(input: {
  userId: string
  title: string
  body: string
  data?: Record<string, string>
}): Promise<DeliveryResult> {
  if (!env.FCM_SERVER_KEY) {
    logger.debug({ userId: input.userId }, 'push skipped (FCM_SERVER_KEY not set)')
    return {
      ok: false,
      status: 'skipped',
      provider: 'unconfigured',
      detail: 'Push provider not configured',
    }
  }
  logger.warn({ userId: input.userId, title: input.title }, 'FCM adapter not implemented; skipping push')
  return {
    ok: false,
    status: 'skipped',
    provider: 'fcm',
    detail: 'Push provider adapter is not implemented',
  }
}

export { resolveEmailProvider }

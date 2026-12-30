import bcrypt from 'bcrypt'
import type { Request, Response } from 'express'
import { env } from '../../config/env.js'
import { logger } from '../../config/logger.js'
import { ApiError } from '../../utils/ApiError.js'
import type { LoginBody, RegisterBody } from './auth.schemas.js'
import { RefreshToken } from './refreshToken.model.js'
import {
  createAccessToken,
  createPasswordResetToken,
  createRefreshTokenValue,
  hashToken,
  refreshExpiryDate,
} from './token.service.js'
import { sendEmail } from '../notifications/providers/delivery.providers.js'
import { ensureAccountHolderProfile } from '../users/users.service.js'
import { User, type UserDocument } from './user.model.js'

export type PublicUser = {
  id: string
  name: string
  email: string
  role: UserDocument['role']
  phone?: string
  city?: string
}

function toPublicUser(user: UserDocument): PublicUser {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone ?? undefined,
    city: user.city ?? undefined,
  }
}

function assertClientLoginEnabled(): void {
  if (!env.CLIENT_LOGIN_ENABLED) {
    throw new ApiError(403, 'Client login is temporarily disabled', {
      code: 'CLIENT_LOGIN_DISABLED',
    })
  }
}

export async function registerUser(input: RegisterBody, meta: { userAgent?: string; ip?: string }) {
  assertClientLoginEnabled()

  const email = input.email.toLowerCase()
  const existing = await User.findOne({ email, deletedAt: null })
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists', {
      code: 'EMAIL_TAKEN',
    })
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS)
  const user = await User.create({
    email,
    name: input.name,
    phone: input.phone,
    city: input.city,
    passwordHash,
    role: 'patient',
  })

  await ensureAccountHolderProfile(String(user._id), user.name)

  return issueSession(user, meta)
}

export async function loginUser(input: LoginBody, meta: { userAgent?: string; ip?: string }) {
  assertClientLoginEnabled()

  const email = input.email.toLowerCase()
  const user = await User.findOne({ email, deletedAt: null }).select('+passwordHash')
  if (!user?.passwordHash) {
    throw new ApiError(401, 'Invalid email or password', { code: 'INVALID_CREDENTIALS' })
  }

  const ok = await bcrypt.compare(input.password, user.passwordHash)
  if (!ok) {
    throw new ApiError(401, 'Invalid email or password', { code: 'INVALID_CREDENTIALS' })
  }

  return issueSession(user, meta)
}

async function issueSession(user: UserDocument, meta: { userAgent?: string; ip?: string }) {
  if (user.callDemoExpiresAt && user.callDemoExpiresAt.getTime() <= Date.now()) {
    throw new ApiError(403, 'This temporary call demo has expired', { code: 'DEMO_EXPIRED' })
  }
  const accessToken = createAccessToken({
    sub: String(user._id),
    email: user.email,
    role: user.role,
    name: user.name,
  })

  const refreshToken = createRefreshTokenValue()
  await RefreshToken.create({
    userId: user._id,
    tokenHash: hashToken(refreshToken),
    expiresAt: refreshExpiryDate(),
    userAgent: meta.userAgent,
    ip: meta.ip,
  })

  return {
    user: toPublicUser(user),
    tokens: {
      accessToken,
      refreshToken,
      expiresIn: env.JWT_ACCESS_EXPIRES,
      tokenType: 'Bearer' as const,
    },
  }
}

export function setRefreshCookie(res: Response, refreshToken: string): void {
  res.cookie(env.REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE ?? env.isProd,
    sameSite: env.COOKIE_SAME_SITE,
    path: `${env.API_PREFIX}/auth`,
    expires: refreshExpiryDate(),
  })
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(env.REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.COOKIE_SECURE ?? env.isProd,
    sameSite: env.COOKIE_SAME_SITE,
    path: `${env.API_PREFIX}/auth`,
  })
}

export function readRefreshToken(req: Request): string | undefined {
  const fromBody =
    typeof req.body === 'object' && req.body && 'refreshToken' in req.body
      ? (req.body as { refreshToken?: string }).refreshToken
      : undefined
  if (fromBody?.trim()) return fromBody.trim()
  const cookie = req.cookies?.[env.REFRESH_COOKIE_NAME]
  return typeof cookie === 'string' && cookie.length > 0 ? cookie : undefined
}

export async function refreshSession(
  rawRefreshToken: string | undefined,
  meta: { userAgent?: string; ip?: string },
) {
  assertClientLoginEnabled()
  if (!rawRefreshToken) {
    throw new ApiError(401, 'Refresh token required', { code: 'REFRESH_REQUIRED' })
  }

  const tokenHash = hashToken(rawRefreshToken)
  const stored = await RefreshToken.findOne({ tokenHash })
  if (!stored || stored.revokedAt || stored.expiresAt.getTime() <= Date.now()) {
    throw new ApiError(401, 'Invalid or expired refresh token', { code: 'REFRESH_INVALID' })
  }

  const user = await User.findOne({ _id: stored.userId, deletedAt: null })
  if (!user) {
    throw new ApiError(401, 'Invalid or expired refresh token', { code: 'REFRESH_INVALID' })
  }

  stored.revokedAt = new Date()
  await stored.save()

  return issueSession(user, meta)
}

export async function logoutSession(rawRefreshToken: string | undefined): Promise<void> {
  if (!rawRefreshToken) return
  await RefreshToken.updateOne(
    { tokenHash: hashToken(rawRefreshToken), revokedAt: null },
    { $set: { revokedAt: new Date() } },
  )
}

export async function logoutAllSessions(userId: string): Promise<void> {
  await RefreshToken.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  )
}

export async function getMe(userId: string): Promise<PublicUser> {
  const user = await User.findOne({ _id: userId, deletedAt: null })
  if (!user) {
    throw new ApiError(401, 'Unauthorized', { code: 'UNAUTHORIZED' })
  }
  return toPublicUser(user)
}

export async function updateMe(
  userId: string,
  input: { name?: string; phone?: string; city?: string },
): Promise<PublicUser> {
  const user = await User.findOne({ _id: userId, deletedAt: null })
  if (!user) {
    throw new ApiError(401, 'Unauthorized', { code: 'UNAUTHORIZED' })
  }
  if (input.name !== undefined) user.name = input.name.trim()
  if (input.phone !== undefined) user.phone = input.phone.trim()
  if (input.city !== undefined) user.city = input.city.trim()
  await user.save()
  return toPublicUser(user)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export async function forgotPassword(
  emailRaw: string,
  opts?: { audience?: 'patient' | 'admin' },
): Promise<{ emailConfigured: boolean }> {
  const emailConfigured =
    env.EMAIL_PROVIDER === 'mock'
      ? true
      : env.EMAIL_PROVIDER === 'resend' || env.EMAIL_PROVIDER === 'auto'
        ? Boolean(env.RESEND_API_KEY)
        : false

  const email = emailRaw.toLowerCase()
  const user = await User.findOne({ email, deletedAt: null })
  if (!user) {
    return { emailConfigured }
  }

  const token = createPasswordResetToken()
  user.passwordResetTokenHash = hashToken(token)
  user.passwordResetExpiresAt = new Date(Date.now() + 30 * 60 * 1000)
  await user.save()

  const baseOrigin = (
    env.corsOrigins[opts?.audience === 'admin' ? 1 : 0] ||
    env.WEB_ORIGIN ||
    'http://localhost:5173'
  ).replace(/\/$/, '')
  const resetPath = opts?.audience === 'admin' ? '/admin/reset-password' : '/reset-password'
  const resetUrl = `${baseOrigin}${resetPath}?token=${encodeURIComponent(token)}`

  const delivery = await sendEmail({
    to: email,
    subject: `Reset your ${env.APP_NAME} password`,
    text: `Use this link within 30 minutes to reset your ${env.APP_NAME} password:\n\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#143A28;max-width:520px;margin:0 auto">
      <h2 style="margin-bottom:8px">Reset your ${escapeHtml(env.APP_NAME)} password</h2>
      <p>Click the button below within 30 minutes to set a new password:</p>
      <p style="margin:24px 0"><a href="${escapeHtml(resetUrl)}" style="background:#1B6B3A;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block">Reset password</a></p>
      <p style="font-size:13px;color:#4C6550">Or copy this link: <a href="${escapeHtml(resetUrl)}">${escapeHtml(resetUrl)}</a></p>
      <p style="font-size:12px;color:#6F8474">If you did not request a password reset, you can safely ignore this email.</p>
    </div>`,
  })

  if (delivery.status === 'failed') {
    logger.warn({ email, detail: delivery.detail }, 'Password reset email failed to send')
  } else if (delivery.status === 'skipped' && !env.isProd) {
    logger.info({ email, resetToken: token }, 'Password reset token issued (email skipped in dev/test)')
  }

  return { emailConfigured }
}

export async function resetPassword(token: string, password: string): Promise<void> {
  const tokenHash = hashToken(token)
  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
    deletedAt: null,
  }).select('+passwordResetTokenHash +passwordResetExpiresAt +passwordHash')

  if (!user) {
    throw new ApiError(400, 'Invalid or expired reset token', { code: 'RESET_INVALID' })
  }

  user.passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS)
  user.passwordResetTokenHash = undefined
  user.passwordResetExpiresAt = undefined
  await user.save()
  await logoutAllSessions(String(user._id))
}

import { createHash, randomBytes } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { env } from '../../config/env.js'
import type { UserRole } from './user.model.js'

export type AccessTokenPayload = {
  sub: string
  email: string
  role: UserRole
  name: string
  typ: 'access'
}

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex')
}

export function createAccessToken(payload: Omit<AccessTokenPayload, 'typ'>): string {
  return jwt.sign({ ...payload, typ: 'access' }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES as jwt.SignOptions['expiresIn'],
  })
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET)
  if (typeof decoded !== 'object' || decoded === null || decoded.typ !== 'access') {
    throw new Error('Invalid access token')
  }
  return decoded as AccessTokenPayload
}

export function createRefreshTokenValue(): string {
  return randomBytes(48).toString('base64url')
}

export function refreshExpiryDate(): Date {
  const match = /^(\d+)([smhd])$/i.exec(env.JWT_REFRESH_EXPIRES.trim())
  const now = Date.now()
  if (!match) {
    return new Date(now + 7 * 24 * 60 * 60 * 1000)
  }
  const amount = Number(match[1])
  const unit = match[2]!.toLowerCase()
  const ms =
    unit === 's'
      ? amount * 1000
      : unit === 'm'
        ? amount * 60 * 1000
        : unit === 'h'
          ? amount * 60 * 60 * 1000
          : amount * 24 * 60 * 60 * 1000
  return new Date(now + ms)
}

export function createPasswordResetToken(): string {
  return randomBytes(32).toString('base64url')
}

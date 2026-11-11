import type { NextFunction, Request, Response } from 'express'
import { ApiError } from '../utils/ApiError.js'
import { verifyAccessToken } from '../modules/auth/token.service.js'
import type { UserRole } from '../modules/auth/user.model.js'

function extractBearer(req: Request): string | undefined {
  const header = req.header('authorization')
  if (!header) return undefined
  const [scheme, token] = header.split(' ')
  if (scheme?.toLowerCase() !== 'bearer' || !token) return undefined
  return token
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractBearer(req)
  if (!token) {
    next()
    return
  }

  try {
    const payload = verifyAccessToken(token)
    req.user = {
      id: payload.sub,
      email: payload.email,
      role: payload.role,
      name: payload.name,
    }
    next()
  } catch {
    next()
  }
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const token = extractBearer(req)
  if (!token) {
    next(new ApiError(401, 'Authentication required', { code: 'UNAUTHORIZED' }))
    return
  }

  try {
    const payload = verifyAccessToken(token)
    req.user = {
      id: payload.sub,
      email: payload.email,
      role: payload.role,
      name: payload.name,
    }
    next()
  } catch {
    next(new ApiError(401, 'Invalid or expired access token', { code: 'UNAUTHORIZED' }))
  }
}

export function authorize(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new ApiError(401, 'Authentication required', { code: 'UNAUTHORIZED' }))
      return
    }
    if (roles.length > 0 && !roles.includes(req.user.role)) {
      next(new ApiError(403, 'Forbidden', { code: 'FORBIDDEN' }))
      return
    }
    next()
  }
}

import type { Request, Response } from 'express'
import { successResponse } from '../../utils/ApiResponse.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import {
  clearRefreshCookie,
  forgotPassword,
  getMe,
  loginUser,
  updateMe,
  logoutAllSessions,
  logoutSession,
  readRefreshToken,
  refreshSession,
  registerUser,
  resetPassword,
  setRefreshCookie,
} from './auth.service.js'
import type { LoginBody, RegisterBody, UpdateMeBody } from './auth.schemas.js'

function clientMeta(req: Request) {
  return {
    userAgent: req.header('user-agent') ?? undefined,
    ip: req.ip,
  }
}

export const register = asyncHandler(async (req: Request, res: Response) => {
  const result = await registerUser(req.body as RegisterBody, clientMeta(req))
  setRefreshCookie(res, result.tokens.refreshToken)
  res.status(201).json(
    successResponse(
      {
        user: result.user,
        tokens: {
          accessToken: result.tokens.accessToken,
          expiresIn: result.tokens.expiresIn,
          tokenType: result.tokens.tokenType,
        },
      },
      'Registered',
    ),
  )
})

export const login = asyncHandler(async (req: Request, res: Response) => {
  const result = await loginUser(req.body as LoginBody, clientMeta(req))
  setRefreshCookie(res, result.tokens.refreshToken)
  res.status(200).json(
    successResponse(
      {
        user: result.user,
        tokens: {
          accessToken: result.tokens.accessToken,
          expiresIn: result.tokens.expiresIn,
          tokenType: result.tokens.tokenType,
        },
      },
      'Logged in',
    ),
  )
})

export const refresh = asyncHandler(async (req: Request, res: Response) => {
  const result = await refreshSession(readRefreshToken(req), clientMeta(req))
  setRefreshCookie(res, result.tokens.refreshToken)
  res.status(200).json(
    successResponse(
      {
        user: result.user,
        tokens: {
          accessToken: result.tokens.accessToken,
          expiresIn: result.tokens.expiresIn,
          tokenType: result.tokens.tokenType,
        },
      },
      'Token refreshed',
    ),
  )
})

export const logout = asyncHandler(async (req: Request, res: Response) => {
  await logoutSession(readRefreshToken(req))
  clearRefreshCookie(res)
  res.status(200).json(successResponse(null, 'Logged out'))
})

export const logoutAll = asyncHandler(async (req: Request, res: Response) => {
  await logoutAllSessions(req.user!.id)
  clearRefreshCookie(res)
  res.status(200).json(successResponse(null, 'Logged out from all sessions'))
})

export const me = asyncHandler(async (req: Request, res: Response) => {
  const user = await getMe(req.user!.id)
  res.status(200).json(successResponse({ user }, 'OK'))
})

export const updateProfile = asyncHandler(async (req: Request, res: Response) => {
  const user = await updateMe(req.user!.id, req.body as UpdateMeBody)
  res.status(200).json(successResponse({ user }, 'Profile updated'))
})

export const forgot = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as { email: string; audience?: 'patient' | 'admin' }
  const result = await forgotPassword(body.email, { audience: body.audience })
  res.status(200).json(
    successResponse(
      { emailConfigured: result.emailConfigured },
      result.emailConfigured
        ? 'If an account exists for that email, password reset instructions were sent'
        : 'Email delivery is not configured yet. Reset link could not be emailed.',
    ),
  )
})

export const reset = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as { token: string; password: string }
  await resetPassword(body.token, body.password)
  clearRefreshCookie(res)
  res.status(200).json(successResponse(null, 'Password updated'))
})

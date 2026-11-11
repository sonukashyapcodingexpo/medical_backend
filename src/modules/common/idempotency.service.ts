import { createHash } from 'node:crypto'
import type { Response } from 'express'
import { ApiError } from '../../utils/ApiError.js'
import { IdempotencyRecord } from './idempotency.model.js'

const TTL_MS = 24 * 60 * 60 * 1000

export function hashRequestBody(body: unknown): string {
  return createHash('sha256').update(JSON.stringify(body ?? {})).digest('hex')
}

export async function loadIdempotentResponse(input: {
  key: string
  accountUserId: string
  route: string
  requestHash: string
}) {
  const existing = await IdempotencyRecord.findOne({
    key: input.key,
    accountUserId: input.accountUserId,
    route: input.route,
  })
  if (!existing) return null
  if (existing.requestHash !== input.requestHash) {
    throw new ApiError(409, 'Idempotency-Key reused with a different payload', {
      code: 'IDEMPOTENCY_CONFLICT',
    })
  }
  return existing
}

export async function saveIdempotentResponse(input: {
  key: string
  accountUserId: string
  route: string
  requestHash: string
  statusCode: number
  responseBody: unknown
}) {
  await IdempotencyRecord.findOneAndUpdate(
    {
      key: input.key,
      accountUserId: input.accountUserId,
      route: input.route,
    },
    {
      $set: {
        requestHash: input.requestHash,
        statusCode: input.statusCode,
        responseBody: input.responseBody,
        expiresAt: new Date(Date.now() + TTL_MS),
      },
      $setOnInsert: {
        key: input.key,
        accountUserId: input.accountUserId,
        route: input.route,
      },
    },
    { upsert: true, new: true },
  )
}

export function replayIdempotent(res: Response, statusCode: number, body: unknown) {
  res.status(statusCode).json(body)
}

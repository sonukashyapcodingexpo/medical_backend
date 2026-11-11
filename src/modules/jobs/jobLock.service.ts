import { randomUUID } from 'node:crypto'
import { env } from '../../config/env.js'
import { JobLock } from './jobLock.model.js'
import { JobRun } from './jobRun.model.js'

export type LockResult =
  | { acquired: true; ownerId: string }
  | { acquired: false; ownerId?: string }

/**
 * Atomically acquire a named job lock for multi-instance safety.
 * Expired locks can be stolen. Callers must release in a finally block.
 */
async function stealExpiredLock(
  jobName: string,
  ownerId: string,
  lockedUntil: Date,
  now: Date,
) {
  return JobLock.findOneAndUpdate(
    {
      jobName,
      lockedUntil: { $lte: now },
    },
    {
      $set: { ownerId, lockedUntil },
      $unset: { lastError: 1 },
    },
    { new: true },
  )
}

export async function acquireJobLock(
  jobName: string,
  ttlMs = env.JOB_LOCK_TTL_MS,
  ownerId = randomUUID(),
): Promise<LockResult> {
  const now = new Date()
  const lockedUntil = new Date(now.getTime() + ttlMs)

  const stolen = await stealExpiredLock(jobName, ownerId, lockedUntil, now)
  if (stolen) {
    return { acquired: true, ownerId }
  }

  try {
    await JobLock.create({ jobName, ownerId, lockedUntil })
    return { acquired: true, ownerId }
  } catch (error) {
    const code =
      typeof error === 'object' && error && 'code' in error
        ? (error as { code?: number }).code
        : undefined
    if (code === 11000) {
      // Another instance holds a non-expired lock (or won the create race).
      const retry = await stealExpiredLock(jobName, ownerId, lockedUntil, new Date())
      if (retry) {
        return { acquired: true, ownerId }
      }
      return { acquired: false }
    }
    throw error
  }
}

export async function releaseJobLock(jobName: string, ownerId: string): Promise<void> {
  await JobLock.deleteOne({ jobName, ownerId })
}

export async function withJobLock<T>(
  jobName: string,
  payloadHash: string,
  work: () => Promise<T>,
  ttlMs = env.JOB_LOCK_TTL_MS,
): Promise<{ ran: boolean; result?: T; skipped?: boolean }> {
  const lock = await acquireJobLock(jobName, ttlMs)
  if (!lock.acquired) {
    await JobRun.create({
      jobName,
      payloadHash,
      status: 'skipped',
      attempts: 1,
      startedAt: new Date(),
      finishedAt: new Date(),
      lastError: 'Lock held by another instance',
    })
    return { ran: false, skipped: true }
  }

  const startedAt = new Date()
  try {
    const result = await work()
    await JobRun.create({
      jobName,
      payloadHash,
      status: 'succeeded',
      attempts: 1,
      startedAt,
      finishedAt: new Date(),
    })
    return { ran: true, result }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Job failed'
    await JobRun.create({
      jobName,
      payloadHash,
      status: 'failed',
      attempts: 1,
      startedAt,
      finishedAt: new Date(),
      lastError: message,
    })
    await JobLock.updateOne({ jobName, ownerId: lock.ownerId }, { $set: { lastError: message } })
    throw error
  } finally {
    await releaseJobLock(jobName, lock.ownerId)
  }
}

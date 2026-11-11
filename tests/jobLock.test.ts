import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { connectDb, disconnectDb } from '../src/config/db.js'
import {
  acquireJobLock,
  releaseJobLock,
  withJobLock,
} from '../src/modules/jobs/jobLock.service.js'
import { JobLock } from '../src/modules/jobs/jobLock.model.js'
import { JobRun } from '../src/modules/jobs/jobRun.model.js'

describe('Phase 0 JobLock primitives', () => {
  let mongo: MongoMemoryServer

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
    await JobLock.syncIndexes()
    await JobRun.syncIndexes()
  })

  afterAll(async () => {
    await disconnectDb()
    await mongo.stop()
  })

  it('acquires and releases a lock', async () => {
    const first = await acquireJobLock('expireReservations', 5_000, 'worker-a')
    expect(first.acquired).toBe(true)

    const second = await acquireJobLock('expireReservations', 5_000, 'worker-b')
    expect(second.acquired).toBe(false)

    await releaseJobLock('expireReservations', 'worker-a')

    const third = await acquireJobLock('expireReservations', 5_000, 'worker-b')
    expect(third.acquired).toBe(true)
    await releaseJobLock('expireReservations', 'worker-b')
  })

  it('withJobLock skips when another instance holds the lock', async () => {
    const held = await acquireJobLock('sendReminders', 5_000, 'worker-a')
    expect(held.acquired).toBe(true)

    const skipped = await withJobLock('sendReminders', 'hash-1', async () => 'ran')
    expect(skipped.ran).toBe(false)
    expect(skipped.skipped).toBe(true)

    const run = await JobRun.findOne({ jobName: 'sendReminders', payloadHash: 'hash-1' }).sort({
      createdAt: -1,
    })
    expect(run?.status).toBe('skipped')

    await releaseJobLock('sendReminders', 'worker-a')
  })

  it('withJobLock records success', async () => {
    const result = await withJobLock('reconcilePayments', 'hash-ok', async () => 42)
    expect(result.ran).toBe(true)
    expect(result.result).toBe(42)

    const run = await JobRun.findOne({
      jobName: 'reconcilePayments',
      payloadHash: 'hash-ok',
      status: 'succeeded',
    })
    expect(run).toBeTruthy()
  })

  it('withJobLock records failure and rethrows', async () => {
    await expect(
      withJobLock('flagExpiredCredentials', 'hash-fail', async () => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')

    const run = await JobRun.findOne({
      jobName: 'flagExpiredCredentials',
      payloadHash: 'hash-fail',
      status: 'failed',
    })
    expect(run?.lastError).toBe('boom')
  })
})

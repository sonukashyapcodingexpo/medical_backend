import { describe, expect, it } from 'vitest'
import { env } from '../src/config/env.js'

describe('Phase 0 env validation', () => {
  it('loads typed configuration for tests', () => {
    expect(env.NODE_ENV).toBe('test')
    expect(env.API_PREFIX).toBe('/api/v1')
    expect(env.APP_NAME).toBe('HealthHome Cares')
    expect(env.corsOrigins.length).toBeGreaterThan(0)
    expect(env.JOB_LOCK_TTL_MS).toBeGreaterThan(0)
    expect(env.isTest).toBe(true)
    expect(env.JWT_ACCESS_SECRET.length).toBeGreaterThanOrEqual(32)
    expect(env.CLIENT_LOGIN_ENABLED).toBe(true)
  })
})

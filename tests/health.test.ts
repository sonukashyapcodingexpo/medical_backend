import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'

describe('Phase 0 health endpoints', () => {
  let mongo: MongoMemoryServer

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
  })

  afterAll(async () => {
    await disconnectDb()
    await mongo.stop()
  })

  it('GET /health returns liveness payload', async () => {
    const app = createApp()
    const res = await request(app).get('/health')

    expect(res.status).toBe(200)
    expect(res.headers['x-request-id']).toBeTruthy()
    expect(res.body.success).toBe(true)
    expect(res.body.data.status).toBe('ok')
    expect(res.body.data.service).toBe('HealthHome Cares')
  })

  it('GET /ready returns ready when Mongo is connected', async () => {
    const app = createApp()
    const res = await request(app).get('/ready')

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.mongo).toBe(true)
  })

  it('GET /ready returns 503 when Mongo is disconnected', async () => {
    await disconnectDb()
    const app = createApp()
    const res = await request(app).get('/ready')

    expect(res.status).toBe(503)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('NOT_READY')

    await connectDb(mongo.getUri())
  })

  it('unknown routes return the standard error envelope', async () => {
    const app = createApp()
    const res = await request(app).get('/api/v1/does-not-exist')

    expect(res.status).toBe(404)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('NOT_FOUND')
    expect(res.body.requestId).toBeTruthy()
  })

  it('OpenAPI stub is available', async () => {
    const app = createApp()
    const res = await request(app).get('/api/v1/docs.json')

    expect(res.status).toBe(200)
    expect(res.body.openapi).toBe('3.0.3')
    expect(res.body.paths['/health']).toBeTruthy()
    expect(res.body.paths['/ready']).toBeTruthy()
  })
})

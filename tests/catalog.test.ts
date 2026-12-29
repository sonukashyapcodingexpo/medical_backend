import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { seedCatalog } from '../src/modules/catalog/catalog.service.js'
import {
  catalogItemSeedDocs,
  equipmentSeedDocs,
  nursingProcedureSeedDocs,
  physioSessionSeedDocs,
  professionalSeedDocs,
} from '../src/modules/catalog/seed.data.js'

describe('Phase 1 public catalog', () => {
  let mongo: MongoMemoryServer
  const app = createApp()

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
    await seedCatalog({ force: true })
  })

  afterAll(async () => {
    await disconnectDb()
    await mongo.stop()
  })

  it('lists hub services with seed parity', async () => {
    const res = await request(app).get(`${env.API_PREFIX}/catalog/services`)
    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    const expectedServices =
      catalogItemSeedDocs.length +
      nursingProcedureSeedDocs.length +
      physioSessionSeedDocs.length
    expect(res.body.meta.total).toBe(expectedServices)
    const ids = res.body.data.map((s: { id: string }) => s.id)
    expect(ids).toContain('doctors')
    expect(ids).toContain('equipment')
  })

  it('lists professionals and returns profile by id', async () => {
    const list = await request(app).get(`${env.API_PREFIX}/catalog/professionals`)
    expect(list.status).toBe(200)
    expect(list.body.meta.total).toBe(professionalSeedDocs.length)

    const rajesh = list.body.data.find((p: { id: string }) => p.id === 'rajesh')
    expect(rajesh).toBeTruthy()
    expect(rajesh.reviewCount).toBe(120)
    expect(rajesh.fees.home_visit.amountPaise).toBe(79900)
    expect(rajesh.modes).toEqual(
      expect.arrayContaining(['on_call', 'video', 'home_visit', 'clinic_visit']),
    )

    const detail = await request(app).get(`${env.API_PREFIX}/catalog/professionals/rajesh`)
    expect(detail.status).toBe(200)
    expect(detail.body.data.clinicAddress).toContain('South Delhi')
    expect(detail.body.data.availability.length).toBeGreaterThan(0)
    expect(detail.body.data.homeVisitAreas).toContain('Noida')
  })

  it('returns 404 for unknown professional', async () => {
    const res = await request(app).get(`${env.API_PREFIX}/catalog/professionals/missing`)
    expect(res.status).toBe(404)
    expect(res.body.code).toBe('PROFESSIONAL_NOT_FOUND')
  })

  it('lists equipment with website rental ladders in paise', async () => {
    const list = await request(app).get(`${env.API_PREFIX}/catalog/equipment`)
    expect(list.status).toBe(200)
    expect(list.body.meta.total).toBe(equipmentSeedDocs.length)

    const bed = await request(app).get(`${env.API_PREFIX}/catalog/equipment/hospital-bed`)
    expect(bed.status).toBe(200)
    expect(bed.body.data.rentalRatesPaise['24h']).toBe(180000)
    expect(bed.body.data.rentalRatesPaise['7d']).toBe(250000)
    expect(bed.body.data.depositPerUnitPaise).toBe(150000)
    expect(bed.body.data.priceStatus).toBe('demo')
  })

  it('returns Delhi NCR coverage areas', async () => {
    const res = await request(app).get(`${env.API_PREFIX}/catalog/areas`)
    expect(res.status).toBe(200)
    expect(res.body.data).toContain('South Delhi')
    expect(res.body.data).toContain('Greater Noida')
  })

  it('OpenAPI includes auth and catalog paths', async () => {
    const res = await request(app).get(`${env.API_PREFIX}/docs.json`)
    expect(res.status).toBe(200)
    expect(res.body.info.version).toBe('0.8.0')
    expect(res.body.paths[`${env.API_PREFIX}/auth/login`]).toBeTruthy()
    expect(res.body.paths[`${env.API_PREFIX}/catalog/professionals/{id}`]).toBeTruthy()
  })
})

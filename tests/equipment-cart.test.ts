import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { seedCatalog } from '../src/modules/catalog/catalog.service.js'
import { EquipmentProduct } from '../src/modules/catalog/equipmentProduct.model.js'

describe('Phase 2 equipment cart + orders', () => {
  let mongo: MongoMemoryServer
  const app = createApp()
  let token = ''
  let addressId = ''

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await connectDb(mongo.getUri())
    await seedCatalog({ force: true })

    const register = await request(app).post(`${env.API_PREFIX}/auth/register`).send({
      name: 'Equip User',
      email: 'equip@example.com',
      password: 'secret12',
    })
    token = register.body.data.tokens.accessToken

    const address = await request(app)
      .post(`${env.API_PREFIX}/users/me/addresses`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        recipientName: 'Equip User',
        line1: '12 Sample Street',
        city: 'Noida',
        pincode: '201301',
        area: 'Noida',
        isDefault: true,
      })
    expect(address.status).toBe(201)
    addressId = address.body.data.id
  })

  afterAll(async () => {
    await disconnectDb()
    await mongo.stop()
  })

  it('updates cart, checks out, and pays equipment order', async () => {
    const put = await request(app)
      .put(`${env.API_PREFIX}/cart`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        lines: [
          {
            productId: 'hospital-bed',
            mode: 'rent',
            durationId: '7d',
            addonIds: ['setup'],
            qty: 1,
          },
          {
            productId: 'bp-monitor',
            mode: 'buy',
            qty: 1,
          },
        ],
      })
    expect(put.status).toBe(200)
    expect(put.body.data.lines).toHaveLength(2)
    expect(put.body.data.payablePaise).toBeGreaterThan(0)

    const stockBefore = await EquipmentProduct.findById('hospital-bed')
    const beforeStock = stockBefore!.stock

    const checkout = await request(app)
      .post(`${env.API_PREFIX}/cart/checkout`)
      .set('Authorization', `Bearer ${token}`)
      .send({ addressId })
    expect(checkout.status).toBe(201)
    expect(checkout.body.data.paymentStatus).toBe('unpaid')
    expect(checkout.body.data.fulfillmentStatus).toBe('scheduled')
    const orderId = checkout.body.data.id as string

    const stockAfter = await EquipmentProduct.findById('hospital-bed')
    expect(stockAfter!.stock).toBe(beforeStock - 1)

    const intent = await request(app)
      .post(`${env.API_PREFIX}/payments/intent`)
      .set('Authorization', `Bearer ${token}`)
      .send({ targetType: 'equipment_order', targetId: orderId })
    expect(intent.status).toBe(201)

    const confirm = await request(app)
      .post(`${env.API_PREFIX}/payments/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ paymentId: intent.body.data.id })
    expect(confirm.status).toBe(200)
    expect(confirm.body.data.payment.status).toBe('paid')
    expect(confirm.body.data.order.paymentStatus).toBe('paid')

    const order = await request(app)
      .get(`${env.API_PREFIX}/equipment/orders/${orderId}`)
      .set('Authorization', `Bearer ${token}`)
    expect(order.status).toBe(200)
    expect(order.body.data.paymentStatus).toBe('paid')
  })

  it('rejects cart lines that exceed stock', async () => {
    await EquipmentProduct.findByIdAndUpdate('oxygen-concentrator', { $set: { stock: 0 } })

    const res = await request(app)
      .put(`${env.API_PREFIX}/cart`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        lines: [
          {
            productId: 'oxygen-concentrator',
            mode: 'rent',
            durationId: '7d',
            qty: 1,
          },
        ],
      })
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('OUT_OF_STOCK')
  })
})

import { ApiError } from '../../utils/ApiError.js'
import { EquipmentProduct } from '../catalog/equipmentProduct.model.js'
import { EquipmentOrder, serializeEquipmentOrder } from '../equipment/equipmentOrder.model.js'
import { assertAddressOwned } from '../users/users.service.js'
import { Cart } from './cart.model.js'

export type CartLineInput = {
  productId: string
  mode: 'buy' | 'rent'
  durationId?: '24h' | '7d' | '30d'
  addonIds?: string[]
  qty: number
}

export function buildLineId(input: CartLineInput): string {
  const duration = input.mode === 'rent' ? (input.durationId ?? '-') : '-'
  const addons = [...(input.addonIds ?? [])].sort().join(',')
  return `${input.productId}|${input.mode}|${duration}|${addons}`
}

async function quoteLine(line: CartLineInput & { lineId: string }) {
  const product = await EquipmentProduct.findOne({ _id: line.productId, published: true })
  if (!product) {
    throw new ApiError(404, `Equipment product not found: ${line.productId}`, {
      code: 'EQUIPMENT_NOT_FOUND',
    })
  }
  if (!product.modes.includes(line.mode)) {
    throw new ApiError(400, `Mode ${line.mode} not supported for ${product.name}`, {
      code: 'VALIDATION_ERROR',
    })
  }
  if (line.qty < 1 || line.qty > product.maxQty) {
    throw new ApiError(400, `Quantity out of range for ${product.name}`, {
      code: 'VALIDATION_ERROR',
    })
  }
  if (line.qty > product.stock) {
    throw new ApiError(409, `Insufficient stock for ${product.name}`, { code: 'OUT_OF_STOCK' })
  }

  let unitPricePaise = 0
  if (line.mode === 'buy') {
    unitPricePaise = product.purchasePricePaise ?? 0
  } else {
    if (!line.durationId) {
      throw new ApiError(400, 'durationId required for rent lines', { code: 'VALIDATION_ERROR' })
    }
    const rates =
      product.rentalRatesPaise instanceof Map
        ? Object.fromEntries(product.rentalRatesPaise.entries())
        : ((product.rentalRatesPaise as Record<string, number> | undefined) ?? {})
    unitPricePaise = rates[line.durationId] ?? 0
    if (!unitPricePaise) {
      throw new ApiError(400, `Duration ${line.durationId} not offered for ${product.name}`, {
        code: 'VALIDATION_ERROR',
      })
    }
  }

  const addonIds = line.addonIds ?? []
  let addonPaise = 0
  for (const addonId of addonIds) {
    const addon = product.addons.find((a) => a.id === addonId)
    if (!addon) {
      throw new ApiError(400, `Unknown addon ${addonId}`, { code: 'VALIDATION_ERROR' })
    }
    const amount = addon.charge === 'per_unit' ? addon.pricePaise * line.qty : addon.pricePaise
    addonPaise += amount
  }

  const depositPaise =
    line.mode === 'rent' ? (product.depositPerUnitPaise ?? 0) * line.qty : 0
  const lineTotalPaise = unitPricePaise * line.qty + addonPaise

  return {
    lineId: line.lineId,
    productId: product.id ?? String(product._id),
    name: product.name,
    mode: line.mode,
    durationId: line.durationId,
    addonIds,
    qty: line.qty,
    unitPricePaise,
    addonPaise,
    depositPaise,
    lineTotalPaise,
  }
}

export async function getCart(accountUserId: string) {
  const cart = await Cart.findOne({ accountUserId })
  const lines = cart?.lines ?? []
  const quoted = []
  for (const line of lines) {
    quoted.push(
      await quoteLine({
        lineId: line.lineId,
        productId: line.productId,
        mode: line.mode as 'buy' | 'rent',
        durationId: line.durationId as '24h' | '7d' | '30d' | undefined,
        addonIds: line.addonIds,
        qty: line.qty,
      }),
    )
  }
  const merchandisePaise = quoted.reduce((sum, l) => sum + l.lineTotalPaise, 0)
  const depositPaise = quoted.reduce((sum, l) => sum + l.depositPaise, 0)
  return {
    lines: quoted,
    merchandisePaise,
    depositPaise,
    payablePaise: merchandisePaise + depositPaise,
    currency: 'INR' as const,
  }
}

export async function putCart(accountUserId: string, lines: CartLineInput[]) {
  const normalized = lines.map((line) => ({
    lineId: buildLineId(line),
    productId: line.productId,
    mode: line.mode,
    durationId: line.durationId,
    addonIds: [...(line.addonIds ?? [])].sort(),
    qty: line.qty,
  }))

  // Validate quotes up front
  for (const line of normalized) {
    await quoteLine(line)
  }

  await Cart.findOneAndUpdate(
    { accountUserId },
    { $set: { lines: normalized } },
    { upsert: true, new: true },
  )
  return getCart(accountUserId)
}

export async function checkoutCart(
  accountUserId: string,
  input: { addressId: string },
) {
  const address = await assertAddressOwned(accountUserId, input.addressId)
  const cartView = await getCart(accountUserId)
  if (!cartView.lines.length) {
    throw new ApiError(400, 'Cart is empty', { code: 'CART_EMPTY' })
  }

  // Decrement stock with guard
  for (const line of cartView.lines) {
    const updated = await EquipmentProduct.findOneAndUpdate(
      {
        _id: line.productId,
        stock: { $gte: line.qty },
        published: true,
      },
      { $inc: { stock: -line.qty } },
      { new: true },
    )
    if (!updated) {
      throw new ApiError(409, `Insufficient stock for ${line.name}`, { code: 'OUT_OF_STOCK' })
    }
  }

  const order = await EquipmentOrder.create({
    accountUserId,
    addressId: input.addressId,
    addressSnapshot: {
      recipientName: address.recipientName,
      phone: address.phone,
      line1: address.line1,
      line2: address.line2,
      city: address.city,
      state: address.state,
      pincode: address.pincode,
      area: address.area,
    },
    lines: cartView.lines,
    merchandisePaise: cartView.merchandisePaise,
    depositPaise: cartView.depositPaise,
    payablePaise: cartView.payablePaise,
    paymentStatus: 'unpaid',
    fulfillmentStatus: 'scheduled',
    statusHistory: [{ status: 'scheduled', at: new Date(), note: 'Order created from cart' }],
  })

  await Cart.findOneAndUpdate({ accountUserId }, { $set: { lines: [] } })
  return serializeEquipmentOrder(order)
}

export async function listOrders(accountUserId: string) {
  const rows = await EquipmentOrder.find({ accountUserId }).sort({ createdAt: -1 })
  return rows.map((row) => serializeEquipmentOrder(row))
}

export async function getOrder(accountUserId: string, orderId: string) {
  const order = await EquipmentOrder.findOne({ _id: orderId, accountUserId })
  if (!order) throw new ApiError(404, 'Equipment order not found', { code: 'ORDER_NOT_FOUND' })
  return serializeEquipmentOrder(order)
}

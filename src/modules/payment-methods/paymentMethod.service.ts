import { Types } from 'mongoose'
import { ApiError } from '../../utils/ApiError.js'
import { PaymentMethod } from './paymentMethod.model.js'

function serialize(doc: InstanceType<typeof PaymentMethod>) {
  const json = doc.toJSON() as Record<string, unknown> & { _id: Types.ObjectId }
  return {
    id: String(json._id),
    type: json.type,
    label: json.label,
    upiId: json.upiId ?? undefined,
    last4: json.last4 ?? undefined,
    brand: json.brand ?? undefined,
    isDefault: Boolean(json.isDefault),
  }
}

export async function listMethods(accountUserId: string) {
  const rows = await PaymentMethod.find({ accountUserId, deletedAt: null }).sort({
    isDefault: -1,
    createdAt: -1,
  })
  return rows.map(serialize)
}

export async function createMethod(
  accountUserId: string,
  input: {
    type: 'upi' | 'card'
    label: string
    upiId?: string
    last4?: string
    brand?: string
    isDefault?: boolean
  },
) {
  if (input.type === 'upi' && !input.upiId?.trim()) {
    throw new ApiError(400, 'UPI id required', { code: 'VALIDATION_ERROR' })
  }
  if (input.type === 'card' && (!input.last4 || input.last4.length !== 4)) {
    throw new ApiError(400, 'Card last4 required', { code: 'VALIDATION_ERROR' })
  }
  const makeDefault = input.isDefault || (await PaymentMethod.countDocuments({ accountUserId, deletedAt: null })) === 0
  if (makeDefault) {
    await PaymentMethod.updateMany({ accountUserId, deletedAt: null }, { $set: { isDefault: false } })
  }
  const created = await PaymentMethod.create({
    accountUserId,
    type: input.type,
    label: input.label.trim(),
    upiId: input.upiId?.trim(),
    last4: input.last4?.trim(),
    brand: input.brand?.trim(),
    isDefault: makeDefault,
  })
  return serialize(created)
}

export async function setDefault(accountUserId: string, id: string) {
  const row = await PaymentMethod.findOne({ _id: id, accountUserId, deletedAt: null })
  if (!row) throw new ApiError(404, 'Payment method not found', { code: 'NOT_FOUND' })
  await PaymentMethod.updateMany({ accountUserId, deletedAt: null }, { $set: { isDefault: false } })
  row.isDefault = true
  await row.save()
  return serialize(row)
}

export async function deleteMethod(accountUserId: string, id: string) {
  const row = await PaymentMethod.findOne({ _id: id, accountUserId, deletedAt: null })
  if (!row) throw new ApiError(404, 'Payment method not found', { code: 'NOT_FOUND' })
  row.deletedAt = new Date()
  await row.save()
  if (row.isDefault) {
    const next = await PaymentMethod.findOne({ accountUserId, deletedAt: null }).sort({ createdAt: -1 })
    if (next) {
      next.isDefault = true
      await next.save()
    }
  }
  return { ok: true }
}

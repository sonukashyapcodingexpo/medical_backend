import { randomUUID } from 'node:crypto'
import { ApiError } from '../../utils/ApiError.js'
import { writeAudit } from '../admin/auditLog.model.js'
import { recordRefundOnInvoice } from '../finance/finance.service.js'
import { Payment } from './payment.model.js'
import { createPhonePeRefund } from './providers/paymentProvider.js'
import { Refund } from './refund.model.js'

function serialize(doc: InstanceType<typeof Refund>) {
  return {
    id: String(doc._id),
    paymentId: String(doc.paymentId),
    targetType: doc.targetType,
    targetId: doc.targetId,
    amountPaise: doc.amountPaise,
    reason: doc.reason,
    requestedBy: String(doc.requestedBy),
    authorizedBy: doc.authorizedBy ? String(doc.authorizedBy) : undefined,
    providerRefundId: doc.providerRefundId ?? undefined,
    status: doc.status,
    statusHistory: doc.statusHistory,
    failureReason: doc.failureReason ?? undefined,
  }
}

export async function createRefund(
  adminUserId: string,
  input: {
    paymentId: string
    amountPaise: number
    reason: string
    idempotencyKey?: string
  },
  meta: { requestId?: string; ip?: string },
) {
  if (input.idempotencyKey) {
    const existing = await Refund.findOne({ idempotencyKey: input.idempotencyKey })
    if (existing) return serialize(existing)
  }

  const payment = await Payment.findById(input.paymentId)
  if (!payment) throw new ApiError(404, 'Payment not found', { code: 'PAYMENT_NOT_FOUND' })
  if (payment.status !== 'paid' && payment.status !== 'refunded') {
    throw new ApiError(409, 'Payment is not refundable', { code: 'PAYMENT_NOT_REFUNDABLE' })
  }
  if (input.amountPaise <= 0 || input.amountPaise > payment.amountPaise) {
    throw new ApiError(400, 'Invalid refund amount', { code: 'VALIDATION_ERROR' })
  }

  const refund = await Refund.create({
    paymentId: payment._id,
    targetType: payment.targetType,
    targetId: payment.targetId,
    amountPaise: input.amountPaise,
    reason: input.reason,
    requestedBy: adminUserId,
    authorizedBy: adminUserId,
    status: 'authorized',
    idempotencyKey: input.idempotencyKey,
    statusHistory: [
      { status: 'requested', at: new Date(), note: input.reason },
      { status: 'authorized', at: new Date(), note: 'Admin authorized' },
    ],
  })

  if (payment.provider === 'phonepe') {
    const merchantRefundTxnId = `RF${String(refund._id)}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 35)
    const originalTxnId = String(payment.providerOrderId || payment.providerPaymentId || '')
    try {
      const result = await createPhonePeRefund({
        merchantUserId: String(payment.accountUserId),
        originalTransactionId: originalTxnId,
        merchantRefundTransactionId: merchantRefundTxnId,
        amountPaise: input.amountPaise,
      })
      refund.providerRefundId = result.providerRefundId
      refund.status = result.state
      refund.failureReason = result.state === 'failed' ? result.message || result.code : undefined
      refund.statusHistory.push({
        status: result.state,
        at: new Date(),
        note: `PhonePe refund: ${result.code || result.state}`,
      })
      await refund.save()
    } catch (err) {
      refund.status = 'failed'
      refund.failureReason = err instanceof Error ? err.message : 'PhonePe refund failed'
      refund.statusHistory.push({
        status: 'failed',
        at: new Date(),
        note: refund.failureReason,
      })
      await refund.save()
      throw err
    }
  } else {
    // Mock provider succeeds immediately
    refund.status = 'succeeded'
    refund.providerRefundId = `mock_rfnd_${randomUUID()}`
    refund.statusHistory.push({ status: 'succeeded', at: new Date(), note: 'Mock refund succeeded' })
    await refund.save()
  }

  if (refund.status === 'succeeded') {
    await recordRefundOnInvoice(String(payment._id), input.amountPaise).catch(() => undefined)
  }

  if (refund.status === 'succeeded' && input.amountPaise >= payment.amountPaise) {
    payment.status = 'refunded'
    payment.statusHistory.push({ status: 'refunded', at: new Date(), note: 'Full refund' })
    await payment.save()
  }

  await writeAudit({
    actorUserId: adminUserId,
    actorRole: 'admin',
    action: 'refund.authorized',
    entityType: 'Refund',
    entityId: String(refund._id),
    after: { amountPaise: refund.amountPaise, status: refund.status },
    requestId: meta.requestId,
    ip: meta.ip,
  })

  return serialize(refund)
}

export async function listRefunds(paymentId?: string) {
  const filter: Record<string, unknown> = {}
  if (paymentId) filter.paymentId = paymentId
  const rows = await Refund.find(filter).sort({ createdAt: -1 }).limit(100)
  return rows.map(serialize)
}

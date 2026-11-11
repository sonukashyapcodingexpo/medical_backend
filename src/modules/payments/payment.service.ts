import { randomUUID } from 'node:crypto'
import { env } from '../../config/env.js'
import { ApiError } from '../../utils/ApiError.js'
import { markBookingUpcoming, serializeBooking } from '../bookings/booking.service.js'
import { Booking } from '../bookings/booking.model.js'
import { EquipmentOrder, serializeEquipmentOrder } from '../equipment/equipmentOrder.model.js'
import { enqueueNotification } from '../notifications/notification.service.js'
import { Payment, type PaymentDocument } from './payment.model.js'
import { createProviderIntent } from './providers/paymentProvider.js'

function serializePayment(doc: PaymentDocument) {
  return {
    id: String(doc._id),
    accountUserId: String(doc.accountUserId),
    targetType: doc.targetType,
    targetId: doc.targetId,
    amountPaise: doc.amountPaise,
    currency: doc.currency,
    provider: doc.provider,
    status: doc.status,
    providerOrderId: doc.providerOrderId ?? undefined,
    providerPaymentId: doc.providerPaymentId ?? undefined,
    clientPayload: doc.clientPayload ?? undefined,
    statusHistory: doc.statusHistory,
    createdAt: doc.createdAt?.toISOString?.(),
  }
}

export async function createPaymentIntent(
  accountUserId: string,
  input: {
    targetType: 'booking' | 'equipment_order'
    targetId: string
    provider?: 'mock' | 'phonepe' | 'razorpay' | 'stripe'
  },
) {
  let amountPaise = 0
  if (input.targetType === 'booking') {
    const booking = await Booking.findOne({ _id: input.targetId, accountUserId })
    if (!booking) throw new ApiError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' })
    if (booking.status !== 'PendingPayment') {
      throw new ApiError(409, 'Booking is not awaiting payment', { code: 'BOOKING_NOT_PAYABLE' })
    }
    if (booking.reservationExpiresAt && booking.reservationExpiresAt.getTime() <= Date.now()) {
      throw new ApiError(409, 'Reservation expired', { code: 'RESERVATION_EXPIRED' })
    }
    amountPaise = booking.pricePaise
  } else {
    const order = await EquipmentOrder.findOne({ _id: input.targetId, accountUserId })
    if (!order) throw new ApiError(404, 'Equipment order not found', { code: 'ORDER_NOT_FOUND' })
    if (order.paymentStatus === 'paid') {
      throw new ApiError(409, 'Order already paid', { code: 'ORDER_ALREADY_PAID' })
    }
    amountPaise = order.payablePaise
  }

  const payment = await Payment.create({
    accountUserId,
    targetType: input.targetType,
    targetId: input.targetId,
    amountPaise,
    currency: 'INR',
    provider: input.provider ?? env.PAYMENT_PROVIDER,
    status: 'created',
    providerOrderId: `pending_${randomUUID()}`,
    statusHistory: [{ status: 'created', at: new Date(), note: 'Intent created' }],
  })

  const intent = await createProviderIntent({
    amountPaise,
    currency: 'INR',
    paymentId: String(payment._id),
    targetType: input.targetType,
    targetId: input.targetId,
  })

  payment.provider = intent.provider
  payment.providerOrderId = intent.providerOrderId
  payment.clientPayload = intent.clientPayload
  await payment.save()

  return serializePayment(payment)
}

async function applyPaidSideEffects(payment: PaymentDocument) {
  if (payment.targetType === 'booking') {
    const booking = await markBookingUpcoming(payment.targetId, String(payment._id))
    // Non-blocking enqueue — do not await provider send.
    void enqueueNotification({
      userId: String(payment.accountUserId),
      templateKey: 'payment.confirmed',
      title: 'Payment confirmed',
      body: 'Your booking payment was confirmed.',
      bookingId: String(booking._id),
      paymentId: String(payment._id),
    }).catch(() => undefined)
    return { booking: serializeBooking(booking) }
  }

  const order = await EquipmentOrder.findById(payment.targetId)
  if (!order) throw new ApiError(404, 'Equipment order not found', { code: 'ORDER_NOT_FOUND' })
  order.paymentStatus = 'paid'
  order.paymentId = payment._id
  order.statusHistory.push({ status: 'paid', at: new Date(), note: 'Payment confirmed' })
  await order.save()
  return { order: serializeEquipmentOrder(order) }
}

export async function confirmPayment(
  accountUserId: string,
  input: {
    paymentId: string
    outcome?: 'success' | 'failed'
    idempotencyKey?: string
  },
) {
  if (input.idempotencyKey) {
    const prior = await Payment.findOne({
      accountUserId,
      idempotencyKey: input.idempotencyKey,
      status: 'paid',
    })
    if (prior) {
      const side = await loadPaidTarget(prior)
      return { payment: serializePayment(prior), ...side }
    }
  }

  const payment = await Payment.findOne({ _id: input.paymentId, accountUserId })
  if (!payment) throw new ApiError(404, 'Payment not found', { code: 'PAYMENT_NOT_FOUND' })

  if (payment.status === 'paid') {
    const side = await loadPaidTarget(payment)
    return { payment: serializePayment(payment), ...side }
  }

  if (payment.status !== 'created') {
    throw new ApiError(409, 'Payment cannot be confirmed', { code: 'PAYMENT_NOT_CONFIRMABLE' })
  }

  const outcome = input.outcome ?? 'success'
  if (outcome === 'failed') {
    payment.status = 'failed'
    payment.statusHistory.push({ status: 'failed', at: new Date(), note: 'Mock failure' })
    await payment.save()
    return { payment: serializePayment(payment) }
  }

  // Late payment after booking expiry: mark failed, do not revive booking.
  if (payment.targetType === 'booking') {
    const booking = await Booking.findById(payment.targetId)
    if (
      booking &&
      (booking.status === 'Expired' ||
        (booking.reservationExpiresAt && booking.reservationExpiresAt.getTime() <= Date.now()))
    ) {
      if (booking.status === 'PendingPayment') {
        booking.status = 'Expired'
        booking.timeline.push({
          at: new Date(),
          status: 'Expired',
          note: 'Expired before late payment',
        })
        await booking.save()
      }
      payment.status = 'failed'
      payment.statusHistory.push({
        status: 'failed',
        at: new Date(),
        note: 'Late payment after reservation expiry — not revived',
      })
      await payment.save()
      throw new ApiError(409, 'Reservation expired', { code: 'RESERVATION_EXPIRED' })
    }
  }

  payment.status = 'paid'
  payment.providerPaymentId = `mock_pay_${randomUUID()}`
  payment.idempotencyKey = input.idempotencyKey
  payment.statusHistory.push({ status: 'paid', at: new Date(), note: 'Mock confirm' })
  await payment.save()

  const side = await applyPaidSideEffects(payment)
  return { payment: serializePayment(payment), ...side }
}

async function loadPaidTarget(payment: PaymentDocument) {
  if (payment.targetType === 'booking') {
    const booking = await Booking.findById(payment.targetId)
    return booking ? { booking: serializeBooking(booking) } : {}
  }
  const order = await EquipmentOrder.findById(payment.targetId)
  return order ? { order: serializeEquipmentOrder(order) } : {}
}

export async function getPayment(accountUserId: string, paymentId: string, isAdmin = false) {
  const payment = await Payment.findOne(
    isAdmin ? { _id: paymentId } : { _id: paymentId, accountUserId },
  )
  if (!payment) throw new ApiError(404, 'Payment not found', { code: 'PAYMENT_NOT_FOUND' })
  return serializePayment(payment)
}

export async function handleMockWebhook(input: {
  providerEventId: string
  paymentId: string
  status: 'paid' | 'failed'
}) {
  const existing = await Payment.findOne({ providerEventId: input.providerEventId })
  if (existing) {
    return { payment: serializePayment(existing), duplicate: true }
  }

  const payment = await Payment.findById(input.paymentId)
  if (!payment) throw new ApiError(404, 'Payment not found', { code: 'PAYMENT_NOT_FOUND' })

  if (payment.status === 'paid') {
    payment.providerEventId = input.providerEventId
    await payment.save()
    return { payment: serializePayment(payment), duplicate: false }
  }

  if (input.status === 'failed') {
    payment.status = 'failed'
    payment.providerEventId = input.providerEventId
    payment.statusHistory.push({ status: 'failed', at: new Date(), note: 'Webhook failed' })
    await payment.save()
    return { payment: serializePayment(payment), duplicate: false }
  }

  payment.status = 'paid'
  payment.providerEventId = input.providerEventId
  payment.providerPaymentId = payment.providerPaymentId ?? `mock_pay_${randomUUID()}`
  payment.statusHistory.push({ status: 'paid', at: new Date(), note: 'Webhook paid' })
  await payment.save()
  await applyPaidSideEffects(payment)
  return { payment: serializePayment(payment), duplicate: false }
}

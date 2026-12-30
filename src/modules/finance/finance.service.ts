import { randomBytes } from 'node:crypto'
import { ApiError } from '../../utils/ApiError.js'
import { AppSettings } from '../admin/appSettings.model.js'
import { writeAudit } from '../admin/auditLog.model.js'
import { Booking } from '../bookings/booking.model.js'
import type { PaymentDocument } from '../payments/payment.model.js'
import { ProfessionalAccount } from '../professionals/professionalAccount.model.js'
import { Invoice } from './invoice.model.js'
import { Payout } from './payout.model.js'
import { Payment } from '../payments/payment.model.js'
import { EquipmentOrder } from '../equipment/equipmentOrder.model.js'
import { User } from '../auth/user.model.js'
import { Address } from '../users/address.model.js'
import { Types } from 'mongoose'

export async function getFinanceSettings() {
  const settings = await AppSettings.findOne({ key: 'default' })
  return {
    platformCommissionPercent:
      typeof settings?.platformCommissionPercent === 'number'
        ? settings.platformCommissionPercent
        : 15,
  }
}

export function computeCommissionSplit(
  grossPaise: number,
  commissionPercent: number,
) {
  const clamped = Math.min(Math.max(commissionPercent, 0), 100)
  const commissionPaise = Math.round((grossPaise * clamped) / 100)
  const netProfessionalPaise = Math.max(grossPaise - commissionPaise, 0)
  return { commissionPercent: clamped, commissionPaise, netProfessionalPaise }
}

function generateInvoiceNumber(now = new Date()): string {
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`
  const rand = randomBytes(3).toString('hex').toUpperCase()
  return `HH-${ym}-${rand}`
}

/** Idempotently issue an invoice when a payment reaches `paid`. */
export async function createInvoiceForPaidPayment(payment: PaymentDocument) {
  const existing = await Invoice.findOne({ paymentId: payment._id })
  if (existing) return existing

  const { platformCommissionPercent } = await getFinanceSettings()
  let professionalId: string | undefined
  if (payment.targetType === 'booking') {
    const booking = await Booking.findById(payment.targetId).select(
      'professionalId',
    )
    professionalId = booking?.professionalId ?? undefined
  }
  const split =
    payment.targetType === 'booking'
      ? computeCommissionSplit(payment.amountPaise, platformCommissionPercent)
      : { commissionPercent: 0, commissionPaise: 0, netProfessionalPaise: 0 }

  return Invoice.create({
    invoiceNumber: `${payment.provider === 'mock' || payment.providerOrderId?.startsWith('SAMPLE-') ? 'SAMPLE-' : ''}${generateInvoiceNumber()}`,
    paymentId: payment._id,
    accountUserId: payment.accountUserId,
    targetType: payment.targetType,
    targetId: payment.targetId,
    professionalId,
    grossPaise: payment.amountPaise,
    commissionPercent: split.commissionPercent,
    commissionPaise: split.commissionPaise,
    netProfessionalPaise: split.netProfessionalPaise,
    currency: payment.currency ?? 'INR',
    status: 'issued',
    issuedAt: new Date(),
  })
}

/** Record a refund adjustment against the payment's invoice if one exists. */
export async function recordRefundOnInvoice(
  paymentId: string,
  refundAmountPaise: number,
) {
  const invoice = await Invoice.findOne({ paymentId })
  if (!invoice) return null
  invoice.refundedPaise = Math.min(
    (invoice.refundedPaise ?? 0) + refundAmountPaise,
    invoice.grossPaise,
  )
  invoice.status =
    invoice.refundedPaise >= invoice.grossPaise
      ? 'refunded'
      : 'partially_refunded'
  await invoice.save()
  return invoice
}

/** Idempotently accrue a pending payout item when a booking is marked Completed. */
export async function accruePayoutForCompletedBooking(bookingId: string) {
  const booking = await Booking.findById(bookingId)
  if (!booking || !booking.professionalId || booking.callDemoExpiresAt) return null

  const existing = await Payout.findOne({ bookingIds: booking._id })
  if (existing) return existing

  const account = await ProfessionalAccount.findOne({
    publicProfessionalId: booking.professionalId,
  })
  if (!account) return null

  const invoice = booking.paymentId
    ? await Invoice.findOne({ paymentId: booking.paymentId })
    : await Invoice.findOne({
        targetType: 'booking',
        targetId: String(booking._id),
      })

  const { platformCommissionPercent } = await getFinanceSettings()
  const split = invoice
    ? {
        commissionPaise: invoice.commissionPaise,
        netProfessionalPaise: Math.max(
          invoice.netProfessionalPaise - (invoice.refundedPaise ?? 0),
          0,
        ),
        grossPaise: invoice.grossPaise,
      }
    : (() => {
        const s = computeCommissionSplit(
          booking.pricePaise,
          platformCommissionPercent,
        )
        return {
          grossPaise: booking.pricePaise,
          commissionPaise: s.commissionPaise,
          netProfessionalPaise: s.netProfessionalPaise,
        }
      })()

  return Payout.create({
    professionalAccountId: account._id,
    professionalId: booking.professionalId,
    bookingIds: [booking._id],
    invoiceIds: invoice ? [invoice._id] : [],
    grossPaise: split.grossPaise,
    commissionPaise: split.commissionPaise,
    amountPaise: split.netProfessionalPaise,
    currency: booking.currency ?? 'INR',
    status: 'pending',
    note: `Accrued from completed booking ${String(booking._id).slice(-6)}`,
  })
}

export async function listInvoices(
  input: { page?: number; limit?: number } = {},
) {
  const page = Math.max(input.page ?? 1, 1)
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100)
  const [rows, total] = await Promise.all([
    Invoice.find()
      .sort({ issuedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Invoice.countDocuments({}),
  ])
  return {
    items: rows.map((inv) => ({
      id: String(inv._id),
      invoiceNumber: inv.invoiceNumber,
      sample: inv.invoiceNumber.startsWith('SAMPLE-'),
      paymentId: String(inv.paymentId),
      accountUserId: String(inv.accountUserId),
      targetType: inv.targetType,
      targetId: inv.targetId,
      professionalId: inv.professionalId ?? undefined,
      grossPaise: inv.grossPaise,
      commissionPercent: inv.commissionPercent,
      commissionPaise: inv.commissionPaise,
      netProfessionalPaise: inv.netProfessionalPaise,
      refundedPaise: inv.refundedPaise ?? 0,
      currency: inv.currency,
      status: inv.status,
      issuedAt: inv.issuedAt.toISOString(),
    })),
    page,
    limit,
    total,
  }
}

/** Load only after the caller has checked permission to read this invoice. */
export async function getInvoiceDetail(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new ApiError(400, 'Invalid invoice ID')
  const invoice = await Invoice.findById(id)
  if (!invoice) throw new ApiError(404, 'Invoice not found')
  const [customer, payment, settings] = await Promise.all([
    User.findById(invoice.accountUserId).select('name email'),
    Payment.findById(invoice.paymentId).select(
      'provider providerOrderId status',
    ),
    AppSettings.findOne({ key: 'default' }),
  ])
  const sample = invoice.invoiceNumber.startsWith('SAMPLE-') || payment?.provider === 'mock' ||
    Boolean(payment?.providerOrderId?.startsWith('SAMPLE-'))
  let address = ''
  let customerState = ''
  let lines: Array<{
    description: string
    quantity: number
    amountPaise: number
  }> = []
  if (invoice.targetType === 'booking') {
    const booking = await Booking.findById(invoice.targetId).select(
      'serviceTitle scheduledDate scheduledSlotStart addressId addressLine',
    )
    if (booking) {
      address = booking.addressLine ?? ''
      lines = [
        {
          description: `${booking.serviceTitle} · ${booking.scheduledDate}`,
          quantity: 1,
          amountPaise: invoice.grossPaise,
        },
      ]
      if (booking.addressId) {
        const saved = await Address.findById(booking.addressId).select(
          'line1 line2 city state pincode',
        )
        if (saved?.state) customerState = saved.state
        if (!address) {
          address = [
            saved?.line1,
            saved?.line2,
            saved?.city,
            saved?.state,
            saved?.pincode,
          ]
            .filter(Boolean)
            .join(', ')
        }
      }
    }
  } else {
    const order = await EquipmentOrder.findById(invoice.targetId).select(
      'lines depositPaise addressSnapshot',
    )
    if (order) {
      const snapshot = order.addressSnapshot as
        | Record<string, unknown>
        | undefined
      if (typeof snapshot?.state === 'string') customerState = snapshot.state
      address = [
        snapshot?.line1,
        snapshot?.city,
        snapshot?.state,
        snapshot?.pincode,
      ]
        .filter(Boolean)
        .join(', ')
      lines = order.lines.map((line) => ({
        description: line.name,
        quantity: line.qty,
        amountPaise: line.lineTotalPaise,
      }))
      if (order.depositPaise > 0)
        lines.push({
          description: 'Refundable rental deposit',
          quantity: 1,
          amountPaise: order.depositPaise,
        })
    }
  }
  if (!lines.length)
    lines = [
      {
        description:
          invoice.targetType === 'booking' ? 'Care booking' : 'Equipment order',
        quantity: 1,
        amountPaise: invoice.grossPaise,
      },
    ]
  const lineTotalPaise = lines.reduce((sum, line) => sum + line.amountPaise, 0)
  if (lineTotalPaise !== invoice.grossPaise) {
    lines.push({
      description:
        lineTotalPaise < invoice.grossPaise
          ? 'Delivery and other charges'
          : 'Order adjustment',
      quantity: 1,
      amountPaise: invoice.grossPaise - lineTotalPaise,
    })
  }

  const supplierLegalName = settings?.supplierLegalName ?? 'HealthHome Cares'
  const supplierGstin = settings?.supplierGstin ?? ''
  const supplierAddress = settings?.supplierAddress ?? ''
  const supplierState = settings?.supplierState ?? 'Delhi'
  const supplierStateCode = settings?.supplierStateCode ?? '07'
  const defaultGstPercent =
    typeof settings?.defaultGstPercent === 'number'
      ? settings.defaultGstPercent
      : 18
  const placeOfSupply = customerState || supplierState
  const isInterState =
    Boolean(customerState) &&
    customerState.trim().toLowerCase() !== supplierState.trim().toLowerCase()
  const gstPercent = defaultGstPercent
  const taxablePaise = Math.round((invoice.grossPaise * 100) / (100 + gstPercent))
  const totalTaxPaise = Math.max(invoice.grossPaise - taxablePaise, 0)
  const cgstPaise = isInterState ? 0 : Math.floor(totalTaxPaise / 2)
  const sgstPaise = isInterState ? 0 : totalTaxPaise - cgstPaise
  const igstPaise = isInterState ? totalTaxPaise : 0

  return {
    id: String(invoice._id),
    invoiceNumber: invoice.invoiceNumber,
    issuedAt: invoice.issuedAt.toISOString(),
    customer: {
      name: customer?.name ?? 'Customer',
      email: customer?.email ?? '',
      address,
      state: customerState,
    },
    supplier: {
      legalName: supplierLegalName,
      gstin: supplierGstin,
      address: supplierAddress,
      state: supplierState,
      stateCode: supplierStateCode,
      email: settings?.supportEmail ?? 'support@healthhome.care',
      phone: settings?.emergencyPhone ?? '',
    },
    payment: {
      method: payment?.provider ?? 'unknown',
      reference: payment?.providerOrderId ?? String(invoice.paymentId),
      status: payment?.status ?? 'unknown',
    },
    tax: {
      configured: Boolean(supplierGstin),
      inclusive: true,
      supplyType: isInterState ? 'inter_state' : 'intra_state',
      placeOfSupply,
      sacOrHsn: invoice.targetType === 'booking' ? '999312' : '9018',
      gstPercent,
      taxablePaise,
      cgstPercent: isInterState ? 0 : gstPercent / 2,
      cgstPaise,
      sgstPercent: isInterState ? 0 : gstPercent / 2,
      sgstPaise,
      igstPercent: isInterState ? gstPercent : 0,
      igstPaise,
      totalTaxPaise,
    },
    targetType: invoice.targetType,
    targetId: invoice.targetId,
    lines,
    grossPaise: invoice.grossPaise,
    refundedPaise: invoice.refundedPaise ?? 0,
    currency: invoice.currency,
    status: invoice.status,
    sample,
  }
}

function serializePayout(p: InstanceType<typeof Payout>) {
  return {
    id: String(p._id),
    professionalAccountId: String(p.professionalAccountId),
    professionalId: p.professionalId,
    bookingIds: (p.bookingIds ?? []).map(String),
    invoiceIds: (p.invoiceIds ?? []).map(String),
    grossPaise: p.grossPaise,
    commissionPaise: p.commissionPaise,
    amountPaise: p.amountPaise,
    currency: p.currency,
    status: p.status,
    reference: p.reference ?? undefined,
    note: p.note ?? undefined,
    settledAt: p.settledAt?.toISOString?.(),
    createdAt: (p as { createdAt?: Date }).createdAt?.toISOString?.(),
  }
}

export async function listPayouts(
  input: {
    page?: number
    limit?: number
    status?: string
    professionalId?: string
  } = {},
) {
  const page = Math.max(input.page ?? 1, 1)
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100)
  const filter: Record<string, unknown> = {}
  if (input.status) filter.status = input.status
  if (input.professionalId) filter.professionalId = input.professionalId
  const [rows, total] = await Promise.all([
    Payout.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Payout.countDocuments(filter),
  ])
  return {
    items: rows.map(serializePayout),
    page,
    limit,
    total,
  }
}

export async function settlePayout(
  payoutId: string,
  adminUserId: string,
  input: { reference?: string; note?: string },
) {
  const payout = await Payout.findById(payoutId)
  if (!payout)
    throw new ApiError(404, 'Payout not found', { code: 'PAYOUT_NOT_FOUND' })
  if (payout.status === 'paid') {
    return serializePayout(payout)
  }
  payout.status = 'paid'
  payout.settledAt = new Date()
  payout.settledByUserId = adminUserId as never
  if (input.reference) payout.reference = input.reference.trim()
  if (input.note) payout.note = input.note.trim()
  await payout.save()

  await writeAudit({
    actorUserId: adminUserId,
    actorRole: 'admin',
    action: 'finance.payout.settle',
    entityType: 'Payout',
    entityId: String(payout._id),
    after: { amountPaise: payout.amountPaise, reference: payout.reference },
  })

  return serializePayout(payout)
}

export async function getProfessionalEarningsSummary(
  professionalAccountId: string,
) {
  const agg = await Payout.aggregate<{
    _id: string
    totalPaise: number
    grossPaise: number
    commissionPaise: number
  }>([
    {
      $match: {
        professionalAccountId: {
          $eq: (
            await ProfessionalAccount.findById(professionalAccountId).select(
              '_id',
            )
          )?._id,
        },
      },
    },
    {
      $group: {
        _id: '$status',
        totalPaise: { $sum: '$amountPaise' },
        grossPaise: { $sum: '$grossPaise' },
        commissionPaise: { $sum: '$commissionPaise' },
      },
    },
  ])
  let pendingPaise = 0
  let paidPaise = 0
  let commissionPaise = 0
  let grossPaise = 0
  for (const row of agg) {
    grossPaise += row.grossPaise
    commissionPaise += row.commissionPaise
    if (row._id === 'paid') paidPaise += row.totalPaise
    else if (row._id === 'pending' || row._id === 'processing')
      pendingPaise += row.totalPaise
  }
  const { platformCommissionPercent } = await getFinanceSettings()
  return {
    simulated: false,
    grossPaise,
    commissionPercent: platformCommissionPercent,
    commissionPaise,
    accruedPaise: pendingPaise + paidPaise,
    availablePaise: pendingPaise,
    paidPaise,
  }
}

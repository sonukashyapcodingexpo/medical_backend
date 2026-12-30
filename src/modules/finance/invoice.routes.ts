import { Router } from 'express'
import { Types, type PipelineStage } from 'mongoose'
import { z } from 'zod'
import { authenticate, authorize } from '../../middlewares/auth.js'
import { ApiError } from '../../utils/ApiError.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { Assignment } from '../assignment/assignment.model.js'
import { Booking } from '../bookings/booking.model.js'
import { assertPortalAccess } from '../professionals/portal.service.js'
import { Invoice } from './invoice.model.js'
import { getInvoiceDetail } from './finance.service.js'

const objectId = z.string().regex(/^[a-f\d]{24}$/i)
const listQuery = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  targetType: z.enum(['booking', 'equipment_order']).optional(),
  targetId: objectId.optional(),
})
const pageSize = 20
type Scope = { ownerId: string } | { professionalId: string }
type Filter = { id?: string; targetId?: string; targetType?: 'booking' | 'equipment_order' }
type Row = {
  _id: Types.ObjectId
  invoiceNumber: string
  issuedAt: Date
  targetType: string
  grossPaise: number
  refundedPaise: number
  currency: string
  status: string
  patientName?: string
}

async function scopeFor(userId: string, professional: boolean): Promise<Scope> {
  if (!professional) return { ownerId: userId }
  const { account } = await assertPortalAccess(userId)
  if (!account.publicProfessionalId) throw new ApiError(403, 'Professional profile is not linked')
  return { professionalId: account.publicProfessionalId }
}

// Both the index and the printable copy use the same access check. The professional
// stored at payment time may be missing or have since been replaced.
async function accessibleInvoices(scope: Scope, filter: Filter, skip: number, limit: number) {
  const where = {
    ...(filter.id && { _id: new Types.ObjectId(filter.id) }),
    ...(filter.targetType && { targetType: filter.targetType }),
    ...(filter.targetId && { targetId: filter.targetId }),
  }
  const page: PipelineStage[] = [
    { $sort: { issuedAt: -1, _id: -1 } },
    { $skip: skip },
    { $limit: limit },
    { $project: {
      invoiceNumber: 1, issuedAt: 1, targetType: 1, grossPaise: 1,
      refundedPaise: 1, currency: 1, status: 1, patientName: 1,
    } },
  ]
  if ('ownerId' in scope) {
    return Invoice.aggregate<Row>([
      { $match: { ...where, accountUserId: new Types.ObjectId(scope.ownerId) } },
      ...page,
    ])
  }
  if (filter.targetType === 'equipment_order') return []
  const { professionalId } = scope
  // Resolve a single invoice to its booking before joining the assignment history.
  const bookingId = filter.id
    ? (await Invoice.findOne({ ...where, targetType: 'booking' }).select('targetId').lean())?.targetId
    : filter.targetId
  if (filter.id && (!bookingId || !Types.ObjectId.isValid(bookingId))) return []
  return Assignment.aggregate<Row>([
    { $match: {
      professionalId,
      status: { $in: ['assigned', 'accepted'] },
      ...(bookingId && { bookingId: new Types.ObjectId(bookingId) }),
    } },
    { $lookup: {
      from: Booking.collection.name, localField: 'bookingId', foreignField: '_id', as: 'visit',
    } },
    { $unwind: '$visit' },
    { $match: {
      'visit.professionalId': professionalId,
      $expr: { $eq: ['$visit.currentAssignmentId', '$_id'] },
    } },
    { $set: { target: { $toString: '$bookingId' } } },
    { $lookup: {
      from: Invoice.collection.name, localField: 'target', foreignField: 'targetId', as: 'invoice',
    } },
    { $unwind: '$invoice' },
    { $match: {
      'invoice.targetType': 'booking',
      $expr: { $eq: ['$invoice.accountUserId', '$visit.accountUserId'] },
    } },
    { $set: { 'invoice.patientName': '$visit.patientName' } },
    { $replaceWith: '$invoice' },
    { $match: where },
    ...page,
  ])
}

export function invoiceRoutes(professional: boolean) {
  const router = Router()
  router.use(authenticate)
  if (professional) router.use(authorize('professional'))
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store')
    next()
  })

  router.get('/', asyncHandler(async (req, res) => {
    const { page, ...filter } = listQuery.parse(req.query)
    const scope = await scopeFor(req.user!.id, professional)
    const rows = await accessibleInvoices(scope, filter, (page - 1) * pageSize, pageSize + 1)
    const items = rows.slice(0, pageSize).map(({ _id, patientName: _name, ...row }) => ({
      id: String(_id),
      ...row,
      sample: row.invoiceNumber.startsWith('SAMPLE-'),
    }))
    res.json(successResponse({ items, page, hasNext: rows.length > pageSize }, 'OK'))
  }))

  router.get('/:id', asyncHandler(async (req, res) => {
    const id = objectId.parse(req.params.id)
    const scope = await scopeFor(req.user!.id, professional)
    const [row] = await accessibleInvoices(scope, { id }, 0, 1)
    if (!row) throw new ApiError(404, 'Invoice not found')
    const invoice = await getInvoiceDetail(id)
    if (!professional) {
      res.json(successResponse(invoice, 'OK'))
      return
    }
    // A professional needs the service and amounts, not the payer's contact
    // details, gateway identifiers or home address.
    res.json(successResponse({
      invoiceNumber: invoice.invoiceNumber,
      issuedAt: invoice.issuedAt,
      customer: { name: row.patientName || 'Patient' },
      supplier: invoice.supplier,
      tax: invoice.tax,
      targetType: invoice.targetType,
      lines: invoice.lines,
      grossPaise: invoice.grossPaise,
      refundedPaise: invoice.refundedPaise,
      currency: invoice.currency,
      status: invoice.status,
      sample: invoice.sample,
    }, 'OK'))
  }))

  return router
}

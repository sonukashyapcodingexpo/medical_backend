import { z } from 'zod'
import { isValidIsoDate, isValidTimeHHMM } from '../common/schedule.js'
import { BOOKING_KINDS, BOOKING_MODES, BOOKING_STATUSES } from './booking.model.js'

export const createBookingBodySchema = z
  .object({
    kind: z.enum(BOOKING_KINDS),
    professionalId: z.string().trim().min(1).optional(),
    patientProfileId: z.string().trim().min(1),
    addressId: z.string().trim().min(1).optional(),
    scheduledDate: z
      .string()
      .refine((v) => isValidIsoDate(v), 'scheduledDate must be a valid YYYY-MM-DD calendar date'),
    scheduledSlotStart: z
      .string()
      .refine((v) => isValidTimeHHMM(v), 'scheduledSlotStart must be valid 24-hour HH:mm (00:00–23:59)'),
    scheduledSlotEnd: z
      .string()
      .refine((v) => isValidTimeHHMM(v), 'scheduledSlotEnd must be valid 24-hour HH:mm (00:00–23:59)'),
    mode: z.enum(BOOKING_MODES),
    serviceTitle: z.string().trim().min(2).max(200),
    serviceArea: z.string().trim().max(80).optional(),
    pricePaise: z.number().int().positive().optional(),
  })
  .refine((v) => v.scheduledSlotEnd > v.scheduledSlotStart, {
    message: 'scheduledSlotEnd must be after scheduledSlotStart',
    path: ['scheduledSlotEnd'],
  })

export const listBookingsQuerySchema = z.object({
  status: z.enum(BOOKING_STATUSES).optional(),
  tab: z.enum(['Upcoming', 'Completed', 'Cancelled']).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
})

export const bookingIdParamsSchema = z.object({
  id: z.string().min(1),
})

export const cancelBookingBodySchema = z.object({
  reason: z.string().trim().max(500).optional(),
})

export type CreateBookingBody = z.infer<typeof createBookingBodySchema>

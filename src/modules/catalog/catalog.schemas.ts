import { z } from 'zod'

const paginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
})

export const listServicesQuerySchema = paginationSchema.extend({
  category: z.string().optional(),
  q: z.string().optional(),
})

export const listProfessionalsQuerySchema = paginationSchema.extend({
  specialty: z.string().optional(),
  role: z.enum(['doctor', 'nurse', 'physiotherapist']).optional(),
  q: z.string().optional(),
  available: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
})

export const professionalIdParamsSchema = z.object({
  id: z.string().min(1),
})

export const listEquipmentQuerySchema = paginationSchema.extend({
  category: z.string().optional(),
  q: z.string().optional(),
})

export const equipmentIdParamsSchema = z.object({
  id: z.string().min(1),
})

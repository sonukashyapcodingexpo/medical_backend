import { z } from 'zod'

const paginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
})

const searchQuerySchema = z
  .string()
  .trim()
  .max(80, 'Search query must be 80 characters or fewer')
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined))

export const listServicesQuerySchema = paginationSchema.extend({
  category: z.string().trim().max(80).optional(),
  q: searchQuerySchema,
})

export const serviceIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(120),
})

export const listProfessionalsQuerySchema = paginationSchema.extend({
  specialty: z.string().trim().max(120).optional(),
  role: z.enum(['doctor', 'nurse', 'physiotherapist']).optional(),
  q: searchQuerySchema,
  available: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
})

export const professionalIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(120),
})

export const listEquipmentQuerySchema = paginationSchema.extend({
  category: z.string().trim().max(80).optional(),
  q: searchQuerySchema,
})

export const equipmentIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(120),
})

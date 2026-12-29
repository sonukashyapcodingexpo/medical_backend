import { z } from 'zod'

export const registerBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(6).max(128),
  phone: z.string().trim().min(8).max(20).optional(),
  city: z.string().trim().max(80).optional(),
})

export const loginBodySchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
})

export const refreshBodySchema = z
  .object({
    refreshToken: z.string().min(1).optional(),
  })
  .default({})

export const forgotBodySchema = z.object({
  email: z.string().trim().email().max(254),
  audience: z.enum(['patient', 'admin']).optional(),
})

export const resetBodySchema = z.object({
  token: z.string().min(1),
  password: z.string().min(6).max(128),
})

export const updateMeBodySchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(8).max(20).optional(),
  city: z.string().trim().max(80).optional(),
})

export type RegisterBody = z.infer<typeof registerBodySchema>
export type LoginBody = z.infer<typeof loginBodySchema>
export type UpdateMeBody = z.infer<typeof updateMeBodySchema>

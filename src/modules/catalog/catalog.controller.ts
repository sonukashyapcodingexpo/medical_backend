import type { Request, Response } from 'express'
import { successResponse } from '../../utils/ApiResponse.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import * as catalogService from './catalog.service.js'

export const listServices = asyncHandler(async (req: Request, res: Response) => {
  const result = await catalogService.listServices(
    req.query as unknown as {
      category?: string
      q?: string
      page: number
      limit: number
    },
  )
  res.status(200).json(successResponse(result.items, 'OK', result.meta))
})

export const getService = asyncHandler(async (req: Request, res: Response) => {
  const service = await catalogService.getServiceById(String(req.params.id))
  res.status(200).json(successResponse(service, 'OK'))
})

export const listProfessionals = asyncHandler(async (req: Request, res: Response) => {
  const result = await catalogService.listProfessionals(
    req.query as unknown as {
      specialty?: string
      role?: 'doctor' | 'nurse' | 'physiotherapist'
      q?: string
      available?: boolean
      page: number
      limit: number
    },
  )
  res.status(200).json(successResponse(result.items, 'OK', result.meta))
})

export const getProfessional = asyncHandler(async (req: Request, res: Response) => {
  const professional = await catalogService.getProfessionalById(String(req.params.id))
  res.status(200).json(successResponse(professional, 'OK'))
})

export const listEquipment = asyncHandler(async (req: Request, res: Response) => {
  const result = await catalogService.listEquipment(
    req.query as unknown as {
      category?: string
      q?: string
      page: number
      limit: number
    },
  )
  res.status(200).json(successResponse(result.items, 'OK', result.meta))
})

export const getEquipment = asyncHandler(async (req: Request, res: Response) => {
  const product = await catalogService.getEquipmentById(String(req.params.id))
  res.status(200).json(successResponse(product, 'OK'))
})

export const listAreas = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json(successResponse(await catalogService.listCoverageAreas(), 'OK'))
})

export const listSpecialties = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json(successResponse(await catalogService.listSpecialties(), 'OK'))
})

export const listBanners = asyncHandler(async (_req: Request, res: Response) => {
  const result = await catalogService.listServices({
    category: 'banner',
    page: 1,
    limit: 50,
  })
  res.status(200).json(successResponse(result.items, 'OK', result.meta))
})

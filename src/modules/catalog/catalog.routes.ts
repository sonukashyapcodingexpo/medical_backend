import { Router } from 'express'
import { optionalAuth } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as reviewService from '../reviews/review.service.js'
import * as catalogController from './catalog.controller.js'
import {
  equipmentIdParamsSchema,
  listEquipmentQuerySchema,
  listProfessionalsQuerySchema,
  listServicesQuerySchema,
  professionalIdParamsSchema,
} from './catalog.schemas.js'

export const catalogRouter = Router()

catalogRouter.use(optionalAuth)

catalogRouter.get(
  '/services',
  validate(listServicesQuerySchema, 'query'),
  catalogController.listServices,
)
catalogRouter.get(
  '/professionals',
  validate(listProfessionalsQuerySchema, 'query'),
  catalogController.listProfessionals,
)
catalogRouter.get(
  '/professionals/:id',
  validate(professionalIdParamsSchema, 'params'),
  catalogController.getProfessional,
)
catalogRouter.get(
  '/professionals/:id/reviews',
  validate(professionalIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const items = await reviewService.listPublishedReviews(String(req.params.id))
    res.status(200).json(successResponse(items, 'OK'))
  }),
)
catalogRouter.get(
  '/equipment',
  validate(listEquipmentQuerySchema, 'query'),
  catalogController.listEquipment,
)
catalogRouter.get(
  '/equipment/:id',
  validate(equipmentIdParamsSchema, 'params'),
  catalogController.getEquipment,
)
catalogRouter.get('/areas', catalogController.listAreas)
catalogRouter.get('/specialties', catalogController.listSpecialties)
catalogRouter.get('/banners', catalogController.listBanners)

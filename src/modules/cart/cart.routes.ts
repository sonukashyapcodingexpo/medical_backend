import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middlewares/auth.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { successResponse } from '../../utils/ApiResponse.js'
import { validate } from '../../utils/validate.js'
import * as cartService from './cart.service.js'

const cartLineSchema = z.object({
  productId: z.string().min(1),
  mode: z.enum(['buy', 'rent']),
  durationId: z.enum(['24h', '7d', '30d']).optional(),
  addonIds: z.array(z.string()).optional(),
  qty: z.number().int().positive().max(20),
})

const putCartSchema = z.object({
  lines: z.array(cartLineSchema),
})

const checkoutSchema = z.object({
  addressId: z.string().min(1),
})

export const cartRouter = Router()
export const equipmentOrdersRouter = Router()

cartRouter.use(authenticate)
equipmentOrdersRouter.use(authenticate)

cartRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const cart = await cartService.getCart(req.user!.id)
    res.status(200).json(successResponse(cart, 'OK'))
  }),
)

cartRouter.put(
  '/',
  validate(putCartSchema),
  asyncHandler(async (req, res) => {
    const cart = await cartService.putCart(req.user!.id, req.body.lines)
    res.status(200).json(successResponse(cart, 'Cart updated'))
  }),
)

cartRouter.post(
  '/checkout',
  validate(checkoutSchema),
  asyncHandler(async (req, res) => {
    const order = await cartService.checkoutCart(req.user!.id, req.body)
    res.status(201).json(successResponse(order, 'Order created'))
  }),
)

equipmentOrdersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orders = await cartService.listOrders(req.user!.id)
    res.status(200).json(successResponse(orders, 'OK'))
  }),
)

equipmentOrdersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const order = await cartService.getOrder(req.user!.id, String(req.params.id))
    res.status(200).json(successResponse(order, 'OK'))
  }),
)

import { randomUUID } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

declare module 'express-serve-static-core' {
  interface Request {
    requestId: string
  }
}

export function requestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id')?.trim()
  const id = incoming && incoming.length > 0 ? incoming : randomUUID()
  req.requestId = id
  res.setHeader('x-request-id', id)
  next()
}

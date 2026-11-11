import type { NextFunction, Request, Response } from 'express'
import type { ZodType } from 'zod'

type RequestTarget = 'body' | 'query' | 'params'

function replaceReadonlyBag(target: Record<string, unknown>, value: unknown): void {
  for (const key of Object.keys(target)) {
    delete target[key]
  }
  Object.assign(target, value as Record<string, unknown>)
}

export function validate<T>(schema: ZodType<T>, target: RequestTarget = 'body') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.parse(req[target])

    if (target === 'body') {
      req.body = parsed
    } else {
      // Express 5 exposes query/params as getter-only; mutate the underlying object.
      replaceReadonlyBag(req[target] as Record<string, unknown>, parsed)
    }

    next()
  }
}

export type ApiErrorBody = {
  field?: string
  message: string
}

export class ApiError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly errors?: ApiErrorBody[]
  readonly isOperational: boolean

  constructor(
    statusCode: number,
    message: string,
    options?: {
      code?: string
      errors?: ApiErrorBody[]
      isOperational?: boolean
      cause?: unknown
    },
  ) {
    super(message, { cause: options?.cause })
    this.name = 'ApiError'
    this.statusCode = statusCode
    this.code = options?.code ?? defaultCode(statusCode)
    this.errors = options?.errors
    this.isOperational = options?.isOperational ?? true
  }
}

function defaultCode(statusCode: number): string {
  switch (statusCode) {
    case 400:
      return 'BAD_REQUEST'
    case 401:
      return 'UNAUTHORIZED'
    case 403:
      return 'FORBIDDEN'
    case 404:
      return 'NOT_FOUND'
    case 409:
      return 'CONFLICT'
    case 422:
      return 'UNPROCESSABLE_ENTITY'
    case 429:
      return 'RATE_LIMITED'
    default:
      return 'INTERNAL_ERROR'
  }
}

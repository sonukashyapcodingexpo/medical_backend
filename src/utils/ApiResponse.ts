export type ApiMeta = {
  page?: number
  limit?: number
  total?: number
  [key: string]: unknown
}

export function successResponse<T>(
  data: T,
  message = 'OK',
  meta?: ApiMeta,
): {
  success: true
  message: string
  data: T
  meta?: ApiMeta
} {
  return meta === undefined
    ? { success: true, message, data }
    : { success: true, message, data, meta }
}

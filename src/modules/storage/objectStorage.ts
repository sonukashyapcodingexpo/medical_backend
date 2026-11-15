import { createHash, createHmac, randomUUID } from 'node:crypto'
import { env } from '../../config/env.js'
import { ApiError } from '../../utils/ApiError.js'

export type StorageProvider = 'mock' | 's3' | 'cloudinary'

function hasS3(): boolean {
  return Boolean(env.S3_BUCKET && env.S3_ACCESS_KEY && env.S3_SECRET_KEY)
}

function hasCloudinary(): boolean {
  return Boolean(
    env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET,
  )
}

export function resolveStorageProvider(): StorageProvider {
  const forced = env.STORAGE_PROVIDER
  if (forced === 'mock') return 'mock'
  if (forced === 'cloudinary') {
    if (!hasCloudinary()) {
      if (env.isProd) {
        throw new ApiError(503, 'Cloudinary is not configured', {
          code: 'STORAGE_NOT_CONFIGURED',
        })
      }
      return 'mock'
    }
    return 'cloudinary'
  }
  if (forced === 's3') {
    if (!hasS3()) {
      if (env.isProd) {
        throw new ApiError(503, 'Object storage is not configured', {
          code: 'STORAGE_NOT_CONFIGURED',
        })
      }
      return 'mock'
    }
    return 's3'
  }
  // auto
  if (hasCloudinary()) return 'cloudinary'
  if (hasS3()) return 's3'
  return 'mock'
}

export function isObjectStorageConfigured(): boolean {
  const provider = resolveStorageProvider()
  return provider === 'cloudinary' || provider === 's3'
}

function safeFileName(fileName: string): string {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)
}

/** Cloudinary signed-upload signature (SHA-1 of sorted params + api_secret). */
export function signCloudinaryParams(
  params: Record<string, string | number>,
  apiSecret: string,
): string {
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&')
  return createHash('sha1').update(`${toSign}${apiSecret}`).digest('hex')
}

function createCloudinaryUploadDescriptor(input: {
  folder: string
  fileName: string
  mimeType: string
  accountUserId: string
}) {
  const cloud = env.CLOUDINARY_CLOUD_NAME!
  const root = (env.CLOUDINARY_FOLDER || 'healthhome').replace(/^\/+|\/+$/g, '')
  const folder = `${root}/${input.folder}`
  // public_id must not repeat `folder` — Cloudinary rejects that signed upload.
  const publicId = `${input.accountUserId}/${randomUUID()}-${safeFileName(input.fileName).replace(/\.[^.]+$/, '')}`
  const timestamp = Math.floor(Date.now() / 1000)
  // Image eager transforms fail PDF uploads (registration certificates). The
  // browser already compresses before this request.
  const signedParams = {
    folder,
    public_id: publicId,
    timestamp,
  }
  const signature = signCloudinaryParams(signedParams, env.CLOUDINARY_API_SECRET!)

  return {
    provider: 'cloudinary' as const,
    bucket: cloud,
    key: `${folder}/${publicId}`,
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloud}/auto/upload`,
    method: 'POST' as const,
    expiresInSeconds: 900,
    headers: {} as Record<string, string>,
    fields: {
      api_key: env.CLOUDINARY_API_KEY!,
      timestamp: String(timestamp),
      signature,
      folder,
      public_id: publicId,
    },
    mimeType: input.mimeType,
  }
}

function createS3UploadDescriptor(input: {
  folder: string
  fileName: string
  mimeType: string
  accountUserId: string
}) {
  const key = `${input.folder}/${input.accountUserId}/${randomUUID()}-${safeFileName(input.fileName)}`
  const expiresInSeconds = 900
  const expires = Math.floor(Date.now() / 1000) + expiresInSeconds
  const signature = createHmac('sha256', env.S3_SECRET_KEY!)
    .update(`${key}:${expires}`)
    .digest('hex')

  const base =
    env.S3_ENDPOINT ??
    `https://${env.S3_BUCKET}.s3.${env.S3_REGION ?? 'ap-south-1'}.amazonaws.com`
  return {
    provider: 's3' as const,
    bucket: env.S3_BUCKET!,
    key,
    uploadUrl: `${base}/${key}?expires=${expires}&signature=${signature}`,
    method: 'PUT' as const,
    expiresInSeconds,
    headers: { 'content-type': input.mimeType },
    fields: undefined as Record<string, string> | undefined,
    mimeType: input.mimeType,
  }
}

function createMockUploadDescriptor(input: {
  folder: string
  fileName: string
  mimeType: string
  accountUserId: string
}) {
  const key = `${input.folder}/${input.accountUserId}/${randomUUID()}-${safeFileName(input.fileName)}`
  return {
    provider: 'mock' as const,
    bucket: 'local-dev',
    key,
    uploadUrl: `${env.APP_URL}${env.API_PREFIX}/storage/mock-upload?key=${encodeURIComponent(key)}`,
    method: 'PUT' as const,
    expiresInSeconds: 900,
    headers: { 'content-type': input.mimeType },
    fields: undefined as Record<string, string> | undefined,
    mimeType: input.mimeType,
  }
}

/** Issue a short-lived upload descriptor (Cloudinary | S3 | mock). */
export function createUploadDescriptor(input: {
  folder: string
  fileName: string
  mimeType: string
  accountUserId: string
}) {
  const provider = resolveStorageProvider()
  if (provider === 'cloudinary') return createCloudinaryUploadDescriptor(input)
  if (provider === 's3') return createS3UploadDescriptor(input)
  if (env.isProd) {
    throw new ApiError(503, 'Object storage is not configured', { code: 'STORAGE_NOT_CONFIGURED' })
  }
  return createMockUploadDescriptor(input)
}

export function createSignedDownloadUrl(
  key: string,
  ttlSeconds = 600,
  opts?: { mimeType?: string },
) {
  const provider = resolveStorageProvider()
  if (provider === 'cloudinary') {
    const cloud = env.CLOUDINARY_CLOUD_NAME!
    const isPdf = (opts?.mimeType ?? '').toLowerCase() === 'application/pdf'
    // PDFs are stored via image/upload but must be delivered as raw/image without f_auto.
    const url = isPdf
      ? `https://res.cloudinary.com/${cloud}/image/upload/${key}.pdf`
      : `https://res.cloudinary.com/${cloud}/image/upload/f_auto,q_auto:good/${key}`
    return {
      provider: 'cloudinary' as const,
      url,
      expiresInSeconds: ttlSeconds,
    }
  }
  if (provider !== 's3') {
    return {
      provider: 'mock' as const,
      url: `${env.APP_URL}${env.API_PREFIX}/storage/mock-download?key=${encodeURIComponent(key)}`,
      expiresInSeconds: ttlSeconds,
    }
  }
  const expires = Math.floor(Date.now() / 1000) + ttlSeconds
  const signature = createHmac('sha256', env.S3_SECRET_KEY!).update(`${key}:${expires}`).digest('hex')
  const base =
    env.S3_ENDPOINT ??
    `https://${env.S3_BUCKET}.s3.${env.S3_REGION ?? 'ap-south-1'}.amazonaws.com`
  return {
    provider: 's3' as const,
    url: `${base}/${key}?expires=${expires}&signature=${signature}`,
    expiresInSeconds: ttlSeconds,
  }
}

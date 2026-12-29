import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { env } from '../../config/env.js'
import { ApiError } from '../../utils/ApiError.js'

export type StorageProvider = 'mock' | 's3' | 'cloudinary'

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'application/pdf'])
const MAX_LOCAL_UPLOAD_BYTES = 10 * 1024 * 1024
const MOCK_STORAGE_ROOT = path.resolve(os.tmpdir(), 'healthhome-mock-storage')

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

function isPrivateFolder(folder: string): boolean {
  return folder === 'applications' || folder === 'reports'
}

export function assertSafeStorageKey(key: string): string {
  const trimmed = key.trim().replace(/^\/+/, '')
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\') || trimmed.includes('\0')) {
    throw new ApiError(400, 'Invalid storage key', { code: 'INVALID_STORAGE_KEY' })
  }
  return trimmed
}

function mockSigningSecret(): string {
  return env.JWT_ACCESS_SECRET
}

function signMockToken(payload: string): string {
  return createHmac('sha256', mockSigningSecret()).update(payload).digest('hex')
}

export function verifyMockToken(payload: string, signature: string): boolean {
  const expected = signMockToken(payload)
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(signature, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

function resolveMockFilePath(key: string): string {
  const clean = assertSafeStorageKey(key)
  const target = path.resolve(MOCK_STORAGE_ROOT, clean)
  const rootWithSep = MOCK_STORAGE_ROOT.endsWith(path.sep)
    ? MOCK_STORAGE_ROOT
    : `${MOCK_STORAGE_ROOT}${path.sep}`
  if (!target.startsWith(rootWithSep)) {
    throw new ApiError(400, 'Invalid storage path', { code: 'INVALID_STORAGE_KEY' })
  }
  return target
}

/** Cloudinary signed-upload / private-download signature (SHA-1 of sorted params + api_secret). */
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

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest()
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )
}

/** Pure node:crypto AWS SigV4 presigned URL (PutObject / GetObject). */
export function createS3PresignedUrl(input: {
  method: 'GET' | 'PUT'
  key: string
  expiresInSeconds: number
  now?: Date
  contentType?: string
}): string {
  const region = env.S3_REGION || 'ap-south-1'
  const bucket = env.S3_BUCKET!
  const accessKey = env.S3_ACCESS_KEY!
  const secretKey = env.S3_SECRET_KEY!
  const ttl = Math.min(Math.max(Math.floor(input.expiresInSeconds), 1), 604_800)
  const now = input.now ?? new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`

  const cleanKey = assertSafeStorageKey(input.key)
  const baseUrl = env.S3_ENDPOINT
    ? new URL(`${env.S3_ENDPOINT.replace(/\/$/, '')}/${bucket}/${cleanKey}`)
    : new URL(`https://${bucket}.s3.${region}.amazonaws.com/${cleanKey}`)
  const canonicalUri = baseUrl.pathname
    .split('/')
    .map((seg) => encodeRfc3986(decodeURIComponent(seg)))
    .join('/')

  const queryParams: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKey}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(ttl),
    'X-Amz-SignedHeaders': 'host',
  }

  const canonicalQuery = Object.keys(queryParams)
    .sort()
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(queryParams[k]!)}`)
    .join('&')

  const canonicalHeaders = `host:${baseUrl.host}\n`
  const canonicalRequest = [
    input.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n')

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n')

  const kDate = hmacSha256(`AWS4${secretKey}`, dateStamp)
  const kRegion = hmacSha256(kDate, region)
  const kService = hmacSha256(kRegion, 's3')
  const kSigning = hmacSha256(kService, 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')

  return `${baseUrl.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`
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
  const isPrivate = isPrivateFolder(input.folder)
  const deliveryType = isPrivate ? 'authenticated' : 'upload'
  // public_id must not repeat `folder` — Cloudinary rejects that signed upload.
  const publicId = `${input.accountUserId}/${randomUUID()}-${safeFileName(input.fileName).replace(/\.[^.]+$/, '')}`
  const timestamp = Math.floor(Date.now() / 1000)

  const signedParams: Record<string, string | number> = {
    folder,
    public_id: publicId,
    timestamp,
    type: deliveryType,
  }
  const signature = signCloudinaryParams(signedParams, env.CLOUDINARY_API_SECRET!)

  const key = `${folder}/${publicId}`
  const publicUrl = !isPrivate
    ? input.mimeType.toLowerCase() === 'application/pdf'
      ? `https://res.cloudinary.com/${cloud}/image/upload/${key}.pdf`
      : `https://res.cloudinary.com/${cloud}/image/upload/f_auto,q_auto:good/${key}`
    : undefined

  return {
    provider: 'cloudinary' as const,
    bucket: cloud,
    key,
    access: isPrivate ? ('private' as const) : ('public' as const),
    publicUrl,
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
      type: deliveryType,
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
  const uploadUrl = createS3PresignedUrl({
    method: 'PUT',
    key,
    expiresInSeconds,
    contentType: input.mimeType,
  })
  const isPrivate = isPrivateFolder(input.folder)
  const region = env.S3_REGION || 'ap-south-1'
  const publicUrl = !isPrivate
    ? env.S3_ENDPOINT
      ? `${env.S3_ENDPOINT.replace(/\/$/, '')}/${env.S3_BUCKET!}/${key}`
      : `https://${env.S3_BUCKET!}.s3.${region}.amazonaws.com/${key}`
    : undefined
  return {
    provider: 's3' as const,
    bucket: env.S3_BUCKET!,
    key,
    access: isPrivate ? ('private' as const) : ('public' as const),
    publicUrl,
    uploadUrl,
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
  const expiresInSeconds = 900
  const expires = Math.floor(Date.now() / 1000) + expiresInSeconds
  const sig = signMockToken(`put:${key}:${expires}:${input.mimeType}`)
  const isPrivate = isPrivateFolder(input.folder)
  const publicUrl = !isPrivate
    ? (() => {
        const dlExpires = Math.floor(Date.now() / 1000) + 3600
        const dlSig = signMockToken(`get:${key}:${dlExpires}:${input.mimeType.toLowerCase()}`)
        return `${env.APP_URL}${env.API_PREFIX}/storage/mock-download?key=${encodeURIComponent(key)}&expires=${dlExpires}&mime=${encodeURIComponent(input.mimeType.toLowerCase())}&sig=${dlSig}`
      })()
    : undefined
  return {
    provider: 'mock' as const,
    bucket: 'local-dev',
    key,
    access: isPrivate ? ('private' as const) : ('public' as const),
    publicUrl,
    uploadUrl: `${env.APP_URL}${env.API_PREFIX}/storage/mock-upload?key=${encodeURIComponent(key)}&expires=${expires}&mime=${encodeURIComponent(input.mimeType)}&sig=${sig}`,
    method: 'PUT' as const,
    expiresInSeconds,
    headers: { 'content-type': input.mimeType },
    fields: undefined as Record<string, string> | undefined,
    mimeType: input.mimeType,
  }
}

/** Issue a short-lived upload descriptor (Cloudinary | S3 | local dev mock). */
export function createUploadDescriptor(input: {
  folder: string
  fileName: string
  mimeType: string
  accountUserId: string
}) {
  if (!ALLOWED_MIME_TYPES.has(input.mimeType)) {
    throw new ApiError(400, 'MIME type not allowed', { code: 'INVALID_MIME' })
  }
  const provider = resolveStorageProvider()
  if (provider === 'cloudinary') return createCloudinaryUploadDescriptor(input)
  if (provider === 's3') return createS3UploadDescriptor(input)
  if (env.isProd) {
    throw new ApiError(503, 'Object storage is not configured', { code: 'STORAGE_NOT_CONFIGURED' })
  }
  return createMockUploadDescriptor(input)
}

/** Save uploaded bytes into bounded local mock storage (dev/test only). */
export async function saveMockObject(input: {
  key: string
  mimeType: string
  bytes: Buffer
  expires: number
  sig: string
  accountUserId: string
}) {
  if (env.isProd) {
    throw new ApiError(503, 'Mock storage is disabled in production', {
      code: 'STORAGE_NOT_CONFIGURED',
    })
  }
  const cleanKey = assertSafeStorageKey(input.key)
  if (!ALLOWED_MIME_TYPES.has(input.mimeType)) {
    throw new ApiError(400, 'MIME type not allowed', { code: 'INVALID_MIME' })
  }
  if (!input.bytes.length || input.bytes.length > MAX_LOCAL_UPLOAD_BYTES) {
    throw new ApiError(400, 'File size must be between 1 byte and 10 MB', {
      code: 'FILE_TOO_LARGE',
    })
  }
  const nowSec = Math.floor(Date.now() / 1000)
  if (!Number.isFinite(input.expires) || input.expires < nowSec) {
    throw new ApiError(403, 'Upload URL expired', { code: 'UPLOAD_EXPIRED' })
  }
  if (!verifyMockToken(`put:${cleanKey}:${input.expires}:${input.mimeType}`, input.sig)) {
    throw new ApiError(403, 'Invalid upload signature', { code: 'INVALID_SIGNATURE' })
  }
  const segments = cleanKey.split('/')
  if (segments.length < 3 || segments[1] !== input.accountUserId) {
    throw new ApiError(403, 'Upload key does not belong to this user', {
      code: 'FORBIDDEN',
    })
  }

  const target = resolveMockFilePath(cleanKey)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, input.bytes)
  await writeFile(`${target}.meta.json`, JSON.stringify({ mimeType: input.mimeType, size: input.bytes.length }))
  return { key: cleanKey, size: input.bytes.length }
}

/** Read bytes from bounded local mock storage after verifying expiring HMAC token. */
export async function readMockObject(input: {
  key: string
  expires: number
  sig: string
  mimeType: string
}) {
  if (env.isProd) {
    throw new ApiError(503, 'Mock storage is disabled in production', {
      code: 'STORAGE_NOT_CONFIGURED',
    })
  }
  const cleanKey = assertSafeStorageKey(input.key)
  const nowSec = Math.floor(Date.now() / 1000)
  if (!Number.isFinite(input.expires) || input.expires < nowSec) {
    throw new ApiError(403, 'Download URL expired', { code: 'DOWNLOAD_EXPIRED' })
  }
  if (!verifyMockToken(`get:${cleanKey}:${input.expires}:${input.mimeType}`, input.sig)) {
    throw new ApiError(403, 'Invalid download signature', { code: 'INVALID_SIGNATURE' })
  }
  const target = resolveMockFilePath(cleanKey)
  try {
    const info = await stat(target)
    if (!info.isFile()) {
      throw new ApiError(404, 'File not found', { code: 'FILE_NOT_FOUND' })
    }
    const bytes = await readFile(target)
    return { bytes, mimeType: input.mimeType }
  } catch (err) {
    if (err instanceof ApiError) throw err
    throw new ApiError(404, 'File not found', { code: 'FILE_NOT_FOUND' })
  }
}

/**
 * Issue a real expiring download URL for a private asset (or public CDN URL when opts.publicAsset=true).
 * Only call from authorized server services after verifying ACLs.
 */
export function createSignedDownloadUrl(
  key: string,
  ttlSeconds = 600,
  opts?: { mimeType?: string; publicAsset?: boolean },
) {
  const cleanKey = assertSafeStorageKey(key)
  const ttl = Math.min(Math.max(Math.floor(ttlSeconds), 30), 3600)
  const mimeType = (opts?.mimeType ?? 'application/octet-stream').toLowerCase()
  const provider = resolveStorageProvider()

  if (provider === 'cloudinary') {
    const cloud = env.CLOUDINARY_CLOUD_NAME!
    const isPdf = mimeType === 'application/pdf'
    if (opts?.publicAsset) {
      const url = isPdf
        ? `https://res.cloudinary.com/${cloud}/image/upload/${cleanKey}.pdf`
        : `https://res.cloudinary.com/${cloud}/image/upload/f_auto,q_auto:good/${cleanKey}`
      return {
        provider: 'cloudinary' as const,
        url,
        expiresInSeconds: ttl,
      }
    }

    // Provider-native expiring signed delivery for authenticated private assets.
    const timestamp = Math.floor(Date.now() / 1000)
    const expiresAt = timestamp + ttl
    const format = isPdf ? 'pdf' : mimeType === 'image/png' ? 'png' : 'jpg'
    const params: Record<string, string | number> = {
      attachment: 'false',
      expires_at: expiresAt,
      format,
      public_id: cleanKey,
      timestamp,
      type: 'authenticated',
    }
    const signature = signCloudinaryParams(params, env.CLOUDINARY_API_SECRET!)
    const qs = new URLSearchParams({
      api_key: env.CLOUDINARY_API_KEY!,
      attachment: 'false',
      expires_at: String(expiresAt),
      format,
      public_id: cleanKey,
      signature,
      timestamp: String(timestamp),
      type: 'authenticated',
    })
    return {
      provider: 'cloudinary' as const,
      url: `https://api.cloudinary.com/v1_1/${cloud}/image/download?${qs.toString()}`,
      expiresInSeconds: ttl,
    }
  }

  if (provider === 's3') {
    const url = createS3PresignedUrl({
      method: 'GET',
      key: cleanKey,
      expiresInSeconds: ttl,
    })
    return {
      provider: 's3' as const,
      url,
      expiresInSeconds: ttl,
    }
  }

  if (env.isProd) {
    throw new ApiError(503, 'Object storage is not configured', { code: 'STORAGE_NOT_CONFIGURED' })
  }

  const expires = Math.floor(Date.now() / 1000) + ttl
  const sig = signMockToken(`get:${cleanKey}:${expires}:${mimeType}`)
  return {
    provider: 'mock' as const,
    url: `${env.APP_URL}${env.API_PREFIX}/storage/mock-download?key=${encodeURIComponent(cleanKey)}&expires=${expires}&mime=${encodeURIComponent(mimeType)}&sig=${sig}`,
    expiresInSeconds: ttl,
  }
}

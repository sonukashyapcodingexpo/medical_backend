import { config as loadDotenv } from 'dotenv'
import { z } from 'zod'

loadDotenv()

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  API_PREFIX: z.string().default('/api/v1'),
  APP_NAME: z.string().default('HealthHome Cares'),
  APP_URL: z.string().url().default('http://localhost:4000'),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES: z.string().default('15m'),
  JWT_REFRESH_EXPIRES: z.string().default('7d'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  REFRESH_COOKIE_NAME: z.string().default('hh_refresh_token'),
  CLIENT_LOGIN_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== 'false'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  BOOKING_RESERVATION_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  JOB_LOCK_TTL_MS: z.coerce.number().int().positive().default(30_000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  SENTRY_DSN: z.string().optional(),
  AGORA_APP_ID: z.string().optional(),
  AGORA_APP_CERTIFICATE: z.string().optional(),
  AGORA_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  AGORA_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== 'false'),
  PAYMENT_PROVIDER: z.enum(['mock', 'phonepe', 'razorpay']).default('mock'),
  PHONEPE_MERCHANT_ID: z.string().optional(),
  PHONEPE_SALT_KEY: z.string().optional(),
  PHONEPE_SALT_INDEX: z.string().optional(),
  PHONEPE_BASE_URL: z.string().url().optional(),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  SMTP_URL: z.string().optional(),
  /** auto | resend | smtp | mock — auto prefers Resend, then SMTP, else mock */
  EMAIL_PROVIDER: z.enum(['auto', 'resend', 'smtp', 'mock']).default('auto'),
  RESEND_API_KEY: z.string().optional(),
  /** e.g. HealthHome <noreply@yourdomain.com> or onboarding@resend.dev for tests */
  EMAIL_FROM: z.string().optional(),
  SMS_PROVIDER_API_KEY: z.string().optional(),
  FCM_SERVER_KEY: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  /** auto | cloudinary | s3 | mock — auto picks cloudinary → s3 → mock */
  STORAGE_PROVIDER: z.enum(['auto', 'cloudinary', 's3', 'mock']).default('auto'),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  CLOUDINARY_FOLDER: z.string().optional(),
  LOCATION_HISTORY_LIMIT: z.coerce.number().int().positive().default(50),
})

export type Env = z.infer<typeof envSchema> & {
  corsOrigins: string[]
  isProd: boolean
  isTest: boolean
}

function parseEnv(raw: NodeJS.ProcessEnv): Env {
  const parsed = envSchema.safeParse(raw)
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n')
    throw new Error(`Invalid environment configuration:\n${details}`)
  }

  const data = parsed.data

  const corsOrigins = data.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  if (data.NODE_ENV === 'production') {
    if (data.AGORA_ENABLED !== false && (!data.AGORA_APP_ID || !data.AGORA_APP_CERTIFICATE)) {
      // Soft warning path: call service throws AGORA_NOT_CONFIGURED at runtime if enabled.
    }
    if (data.PAYMENT_PROVIDER !== 'mock') {
      if (data.PAYMENT_PROVIDER === 'phonepe' && (!data.PHONEPE_MERCHANT_ID || !data.PHONEPE_SALT_KEY)) {
        throw new Error('PHONEPE_MERCHANT_ID and PHONEPE_SALT_KEY required when PAYMENT_PROVIDER=phonepe')
      }
      if (
        data.PAYMENT_PROVIDER === 'razorpay' &&
        (!data.RAZORPAY_KEY_ID || !data.RAZORPAY_KEY_SECRET)
      ) {
        throw new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET required when PAYMENT_PROVIDER=razorpay')
      }
    }
  }

  return {
    ...data,
    CLIENT_LOGIN_ENABLED: data.CLIENT_LOGIN_ENABLED ?? true,
    AGORA_ENABLED: data.AGORA_ENABLED ?? true,
    corsOrigins,
    isProd: data.NODE_ENV === 'production',
    isTest: data.NODE_ENV === 'test',
  }
}

export const env = parseEnv(process.env)

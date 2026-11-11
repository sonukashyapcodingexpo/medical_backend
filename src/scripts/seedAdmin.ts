/**
 * Item 18 — create or promote a SuperAdmin user.
 * Usage:
 *   npx tsx src/scripts/seedAdmin.ts
 *   npx tsx src/scripts/seedAdmin.ts --email=ops@healthhome.care --password=ChangeMeAdmin1!
 */
import bcrypt from 'bcrypt'
import { connectDb, disconnectDb } from '../config/db.js'
import { env } from '../config/env.js'
import { logger } from '../config/logger.js'
import { User } from '../modules/auth/user.model.js'

function arg(name: string, fallback: string): string {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  if (!hit) return fallback
  return hit.slice(name.length + 3) || fallback
}

export function validateAdminSeedInput(input: {
  email: string
  password: string
  name: string
}): string | null {
  const email = input.email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Invalid email'
  if (input.password.length < 8) return 'Password must be at least 8 characters'
  if (input.name.trim().length < 2) return 'Name too short'
  return null
}

async function main() {
  const email = arg('email', 'admin@healthhome.care')
  const password = arg('password', 'HealthHome-Admin1')
  const name = arg('name', 'HealthHome Admin')

  const invalid = validateAdminSeedInput({ email, password, name })
  if (invalid) {
    logger.error({ invalid }, 'seedAdmin validation failed')
    process.exitCode = 1
    return
  }

  await connectDb()
  const normalized = email.trim().toLowerCase()
  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS)
  const existing = await User.findOne({ email: normalized, deletedAt: null })

  if (existing) {
    existing.role = 'admin'
    existing.passwordHash = passwordHash
    existing.name = name.trim()
    await existing.save()
    logger.info(
      { email: normalized, id: String(existing._id), action: 'updated' },
      'Admin user updated',
    )
  } else {
    const created = await User.create({
      email: normalized,
      name: name.trim(),
      passwordHash,
      role: 'admin',
    })
    logger.info(
      { email: normalized, id: String(created._id), action: 'created' },
      'Admin user created',
    )
  }

  logger.info(
    {
      loginEmail: normalized,
      note: 'Use this account on SuperAdmin with VITE_USE_MOCK=false',
    },
    'seedAdmin finished',
  )
  await disconnectDb()
}

if (process.argv[1] && /seedAdmin\.(ts|js)$/.test(process.argv[1].replace(/\\/g, '/'))) {
  main().catch(async (error) => {
    logger.error({ err: error }, 'seedAdmin failed')
    await disconnectDb().catch(() => undefined)
    process.exitCode = 1
  })
}

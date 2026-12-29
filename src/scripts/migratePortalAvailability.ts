/**
 * One-time idempotent migration: copies legacy ProfessionalAccount.availability
 * into canonical catalog Professional.availability (only when catalog availability
 * is currently empty), then unsets the deprecated field on ProfessionalAccount.
 *
 * Usage:
 *   npx tsx src/scripts/migratePortalAvailability.ts            (dry run)
 *   npx tsx src/scripts/migratePortalAvailability.ts --apply    (write changes)
 */
import mongoose from 'mongoose'
import { connectDb, disconnectDb } from '../config/db.js'
import { env } from '../config/env.js'
import { Professional } from '../modules/catalog/professional.model.js'
import { dayNumberToWeekday, validateAvailabilityWindows } from '../modules/common/schedule.js'

const apply = process.argv.includes('--apply')

async function run() {
  await connectDb(env.MONGODB_URI)
  const coll = mongoose.connection.collection('professionalaccounts')
  const legacyDocs = await coll
    .find({ availability: { $exists: true, $ne: [] } })
    .toArray()

  let copied = 0
  let unsetCount = 0
  let skippedInvalid = 0

  for (const doc of legacyDocs) {
    const publicId = typeof doc.publicProfessionalId === 'string' ? doc.publicProfessionalId : ''
    const slots = Array.isArray(doc.availability) ? doc.availability : []

    if (publicId && slots.length > 0) {
      const pro = await Professional.findById(publicId)
      if (pro && (!pro.availability || pro.availability.length === 0)) {
        try {
          const normalized = validateAvailabilityWindows(
            slots.map((s: Record<string, unknown>) => ({
              day: dayNumberToWeekday(Number(s.dayOfWeek ?? 1)),
              from: String(s.startTime ?? '').trim(),
              to: String(s.endTime ?? '').trim(),
              isAvailable: s.isAvailable !== false,
            })),
          )
          if (apply) {
            pro.availability = normalized as never
            await pro.save()
          }
          copied += 1
        } catch {
          skippedInvalid += 1
        }
      }
    }

    if (apply) {
      await coll.updateOne({ _id: doc._id }, { $unset: { availability: '' } })
    }
    unsetCount += 1
  }

  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      found: legacyDocs.length,
      copiedToCatalog: copied,
      skippedInvalid,
      legacyFieldToUnset: unsetCount,
    }),
  )
  await disconnectDb()
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})

import { connectDb, disconnectDb } from '../config/db.js'
import { logger } from '../config/logger.js'
import { ensureDefaultSpecialties } from '../modules/catalog/catalog.service.js'
import { Specialty } from '../modules/catalog/specialty.model.js'
import { DEFAULT_SPECIALTIES } from '../modules/catalog/specialty.seed.js'

async function main() {
  await connectDb()
  const result = await ensureDefaultSpecialties()
  const rows = await Specialty.find().sort({ sort: 1, name: 1 }).lean()
  logger.info(
    {
      result,
      expected: DEFAULT_SPECIALTIES.length,
      count: rows.length,
      names: rows.map((r) => r.name),
    },
    'seedSpecialties finished',
  )
  await disconnectDb()
}

main().catch(async (error) => {
  logger.error({ err: error }, 'seedSpecialties failed')
  await disconnectDb().catch(() => undefined)
  process.exitCode = 1
})

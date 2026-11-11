import { connectDb, disconnectDb } from '../config/db.js'
import { logger } from '../config/logger.js'
import {
  ensureDummyNurseCatalog,
  ensureDummyPhysioCatalog,
} from '../modules/catalog/catalog.service.js'
import { Professional } from '../modules/catalog/professional.model.js'
import { CatalogItem } from '../modules/catalog/catalogItem.model.js'

async function main() {
  await connectDb()
  const nursesResult = await ensureDummyNurseCatalog()
  const physioResult = await ensureDummyPhysioCatalog()
  const nurses = await Professional.find({ role: 'nurse' }).sort({ name: 1 }).select('name specialty')
  const physios = await Professional.find({ role: 'physiotherapist' })
    .sort({ name: 1 })
    .select('name specialty')
  const procedures = await CatalogItem.find({ category: 'nursing' }).sort({ sort: 1 }).select('title')
  const sessions = await CatalogItem.find({ category: 'physiotherapy' })
    .sort({ sort: 1 })
    .select('title')
  logger.info(
    {
      nursesResult,
      physioResult,
      nurseCount: nurses.length,
      nurses: nurses.map((n) => n.name),
      physioCount: physios.length,
      physiotherapists: physios.map((n) => n.name),
      procedureCount: procedures.length,
      procedures: procedures.map((p) => p.title),
      sessionCount: sessions.length,
      sessions: sessions.map((p) => p.title),
    },
    'seed professionals finished',
  )
  await disconnectDb()
}

main().catch(async (error) => {
  logger.error({ err: error }, 'seedNurses failed')
  await disconnectDb().catch(() => undefined)
  process.exitCode = 1
})

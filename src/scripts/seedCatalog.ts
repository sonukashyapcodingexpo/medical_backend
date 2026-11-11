import { connectDb, disconnectDb } from '../config/db.js'
import { logger } from '../config/logger.js'
import { seedCatalog } from '../modules/catalog/catalog.service.js'

async function main() {
  const force = process.argv.includes('--force')
  await connectDb()
  const result = await seedCatalog({ force })
  logger.info(result, 'seedCatalog finished')
  await disconnectDb()
}

main().catch(async (error) => {
  logger.error({ err: error }, 'seedCatalog failed')
  await disconnectDb().catch(() => undefined)
  process.exitCode = 1
})

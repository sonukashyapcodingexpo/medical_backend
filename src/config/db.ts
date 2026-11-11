import mongoose from 'mongoose'
import { env } from './env.js'
import { logger } from './logger.js'

export async function connectDb(uri = env.MONGODB_URI): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true)
  await mongoose.connect(uri)
  // Ensure unique indexes (e.g. JobLock.jobName) exist before lock/create races.
  await Promise.all(
    Object.values(mongoose.models).map((model) => model.syncIndexes()),
  )
  logger.info({ uri: uri.replace(/\/\/.*@/, '//***@') }, 'MongoDB connected')
  return mongoose
}

export async function disconnectDb(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect()
    logger.info('MongoDB disconnected')
  }
}

export function isDbReady(): boolean {
  return mongoose.connection.readyState === 1
}

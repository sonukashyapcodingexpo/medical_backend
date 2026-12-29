import { ApiError } from '../../utils/ApiError.js'
import { AppSettings } from '../admin/appSettings.model.js'
import { CatalogItem } from './catalogItem.model.js'
import { DELHI_NCR_AREAS } from './catalog.types.js'
import { EquipmentProduct } from './equipmentProduct.model.js'
import {
  generateAvailableSlotsForDate,
  isValidIsoDate,
  timeToMinutes,
} from '../common/schedule.js'
import { Booking } from '../bookings/booking.model.js'
import { Professional } from './professional.model.js'
import { Specialty } from './specialty.model.js'
import { DEFAULT_SPECIALTIES, specialtyIdFromName } from './specialty.seed.js'
import {
  catalogItemSeedDocs,
  equipmentSeedDocs,
  nurseSeedDocs,
  nursingProcedureSeedDocs,
  physioSeedDocs,
  physioSessionSeedDocs,
  professionalSeedDocs,
} from './seed.data.js'
import { sanitizePublicProfessional } from './privacy.js'

function serializeDoc<T extends { toJSON: () => unknown }>(doc: T) {
  return doc.toJSON()
}

function serializePublicProfessional(doc: { toJSON: () => unknown }) {
  return sanitizePublicProfessional(serializeDoc(doc) as Record<string, unknown>)
}

export async function seedCatalog(options?: { force?: boolean }) {
  const force = options?.force === true
  const specialtiesResult = await ensureDefaultSpecialties()

  const [services, professionals, equipment] = await Promise.all([
    CatalogItem.countDocuments(),
    Professional.countDocuments(),
    EquipmentProduct.countDocuments(),
  ])

  if (!force && services + professionals + equipment > 0) {
    return {
      seeded: false,
      specialties: specialtiesResult,
      counts: { services, professionals, equipment },
      message: 'Catalog already has data; specialties ensured. Pass force=true to replace catalog.',
    }
  }

  if (force) {
    await Promise.all([
      CatalogItem.deleteMany({}),
      Professional.deleteMany({}),
      EquipmentProduct.deleteMany({}),
      Specialty.deleteMany({}),
    ])
    await ensureDefaultSpecialties()
  }

  await CatalogItem.insertMany([
    ...catalogItemSeedDocs,
    ...nursingProcedureSeedDocs,
    ...physioSessionSeedDocs,
  ])
  await Professional.insertMany(professionalSeedDocs)
  await EquipmentProduct.insertMany(equipmentSeedDocs)

  return {
    seeded: true,
    specialties: await ensureDefaultSpecialties(),
    counts: {
      services:
        catalogItemSeedDocs.length +
        nursingProcedureSeedDocs.length +
        physioSessionSeedDocs.length,
      professionals: professionalSeedDocs.length,
      equipment: equipmentSeedDocs.length,
    },
    message: 'Catalog seed applied',
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export async function listServices(query: {
  category?: string
  q?: string
  page: number
  limit: number
}) {
  const filter: Record<string, unknown> = { active: true }
  if (query.category && query.category !== 'All') {
    filter.category = query.category
  }
  const q = query.q?.trim()
  if (q) {
    const safe = escapeRegex(q)
    filter.$or = [
      { title: { $regex: safe, $options: 'i' } },
      { description: { $regex: safe, $options: 'i' } },
    ]
  }

  const skip = (query.page - 1) * query.limit
  const [items, total] = await Promise.all([
    CatalogItem.find(filter).sort({ sort: 1, title: 1 }).skip(skip).limit(query.limit),
    CatalogItem.countDocuments(filter),
  ])

  return {
    items: items.map(serializeDoc),
    meta: { page: query.page, limit: query.limit, total },
  }
}

export async function getServiceById(id: string) {
  const doc = await CatalogItem.findOne({ _id: id, active: true })
  if (!doc) {
    throw new ApiError(404, 'Service not found', { code: 'SERVICE_NOT_FOUND' })
  }
  return serializeDoc(doc)
}

export async function listProfessionals(query: {
  specialty?: string
  role?: 'doctor' | 'nurse' | 'physiotherapist'
  q?: string
  available?: boolean
  page: number
  limit: number
}) {
  const filter: Record<string, unknown> = { active: true }
  if (query.specialty) filter.specialty = query.specialty
  if (query.role) filter.role = query.role
  if (query.available != null) filter.isAvailable = query.available
  const q = query.q?.trim()
  if (q) {
    const safe = escapeRegex(q)
    filter.$or = [
      { name: { $regex: safe, $options: 'i' } },
      { specialty: { $regex: safe, $options: 'i' } },
    ]
  }

  const skip = (query.page - 1) * query.limit
  const [items, total] = await Promise.all([
    Professional.find(filter).sort({ name: 1 }).skip(skip).limit(query.limit),
    Professional.countDocuments(filter),
  ])

  return {
    items: items.map(serializePublicProfessional),
    meta: { page: query.page, limit: query.limit, total },
  }
}

export async function getProfessionalById(id: string) {
  const doc = await Professional.findOne({ _id: id, active: true })
  if (!doc) {
    throw new ApiError(404, 'Professional not found', { code: 'PROFESSIONAL_NOT_FOUND' })
  }
  return serializePublicProfessional(doc)
}

export async function getProfessionalAvailableSlots(id: string, date: string) {
  if (!isValidIsoDate(date)) {
    throw new ApiError(400, 'date must be a valid YYYY-MM-DD calendar date', {
      code: 'VALIDATION_ERROR',
    })
  }
  const pro = await Professional.findOne({ _id: id, active: true })
  if (!pro) {
    throw new ApiError(404, 'Professional not found', { code: 'PROFESSIONAL_NOT_FOUND' })
  }
  if (!pro.isAvailable) {
    return { date, professionalId: id, slots: [] as Array<{ start: string; end: string }> }
  }
  const bookings = await Booking.find({
    professionalId: id,
    scheduledDate: date,
    status: { $in: ['PendingPayment', 'Upcoming', 'Active'] },
  })
    .select('scheduledSlotStart scheduledSlotEnd')
    .lean()
  const bookedIntervals = bookings
    .map((b) => ({
      startMin: timeToMinutes(b.scheduledSlotStart),
      endMin: timeToMinutes(b.scheduledSlotEnd),
    }))
    .filter((i) => i.startMin >= 0 && i.endMin > i.startMin)

  const slots = generateAvailableSlotsForDate(
    pro.availability as Array<{ day: string; from: string; to: string; isAvailable?: boolean }>,
    date,
    pro.consultationMinutes || 30,
    bookedIntervals,
  )
  return { date, professionalId: id, slotMinutes: pro.consultationMinutes || 30, slots }
}

export async function listEquipment(query: {
  category?: string
  q?: string
  page: number
  limit: number
}) {
  const filter: Record<string, unknown> = { published: true }
  if (query.category) filter.category = query.category
  const q = query.q?.trim()
  if (q) {
    const safe = escapeRegex(q)
    filter.$or = [
      { name: { $regex: safe, $options: 'i' } },
      { subtitle: { $regex: safe, $options: 'i' } },
    ]
  }

  const skip = (query.page - 1) * query.limit
  const [items, total] = await Promise.all([
    EquipmentProduct.find(filter).sort({ name: 1 }).skip(skip).limit(query.limit),
    EquipmentProduct.countDocuments(filter),
  ])

  return {
    items: items.map(serializeDoc),
    meta: { page: query.page, limit: query.limit, total },
  }
}

export async function getEquipmentById(id: string) {
  const doc = await EquipmentProduct.findOne({ _id: id, published: true })
  if (!doc) {
    throw new ApiError(404, 'Equipment product not found', { code: 'EQUIPMENT_NOT_FOUND' })
  }
  return serializeDoc(doc)
}

export async function listCoverageAreas() {
  const settings = await AppSettings.findOne({ key: 'default' }).lean()
  const areas = Array.isArray(settings?.areas)
    ? settings.areas.map(String).map((a) => a.trim()).filter(Boolean)
    : []
  return areas.length ? areas : [...DELHI_NCR_AREAS]
}

/** Insert demo physiotherapists and session prices when those ids are missing. Does not replace existing rows. */
export async function ensureDummyPhysioCatalog() {
  let physiotherapistsInserted = 0
  let sessionsInserted = 0
  for (const doc of physioSeedDocs) {
    const result = await Professional.updateOne(
      { _id: doc._id },
      { $setOnInsert: doc },
      { upsert: true },
    )
    if (result.upsertedCount) physiotherapistsInserted += 1
  }
  for (const doc of physioSessionSeedDocs) {
    const result = await CatalogItem.updateOne(
      { _id: doc._id },
      { $setOnInsert: doc },
      { upsert: true },
    )
    if (result.upsertedCount) sessionsInserted += 1
  }
  return {
    physiotherapistsInserted,
    sessionsInserted,
    physiotherapists: physioSeedDocs.length,
    sessions: physioSessionSeedDocs.length,
  }
}

/** Insert demo nurses and nursing procedures when those ids are missing. Does not replace existing rows. */
export async function ensureDummyNurseCatalog() {
  let nursesInserted = 0
  let proceduresInserted = 0
  for (const doc of nurseSeedDocs) {
    const result = await Professional.updateOne(
      { _id: doc._id },
      { $setOnInsert: doc },
      { upsert: true },
    )
    if (result.upsertedCount) nursesInserted += 1
  }
  for (const doc of nursingProcedureSeedDocs) {
    const result = await CatalogItem.updateOne(
      { _id: doc._id },
      { $setOnInsert: doc },
      { upsert: true },
    )
    if (result.upsertedCount) proceduresInserted += 1
  }
  return {
    nursesInserted,
    proceduresInserted,
    nurses: nurseSeedDocs.length,
    procedures: nursingProcedureSeedDocs.length,
  }
}

export async function ensureDefaultSpecialties() {
  let inserted = 0
  for (const row of DEFAULT_SPECIALTIES) {
    const id = specialtyIdFromName(row.name)
    if (!id) continue
    const result = await Specialty.findByIdAndUpdate(
      id,
      {
        $setOnInsert: {
          _id: id,
          name: row.name,
          subtitle: row.subtitle,
          active: true,
          sort: row.sort,
        },
      },
      { upsert: true, new: true, rawResult: true },
    )
    // upsertedCount is present when a new doc was inserted
    if ((result as { upsertedCount?: number }).upsertedCount) inserted += 1
  }
  return { seeded: inserted > 0, inserted }
}

export async function listSpecialties(options?: { activeOnly?: boolean }) {
  await ensureDefaultSpecialties()
  const filter: Record<string, unknown> = {}
  if (options?.activeOnly !== false) filter.active = true
  const items = await Specialty.find(filter).sort({ sort: 1, name: 1 }).limit(200)
  return items.map((i) => i.toJSON())
}

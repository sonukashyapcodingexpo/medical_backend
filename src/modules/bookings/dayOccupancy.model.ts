import { Schema, model } from 'mongoose'

const slotEntrySchema = new Schema(
  {
    bookingId: { type: String, required: true },
    startMin: { type: Number, required: true },
    endMin: { type: Number, required: true },
  },
  { _id: false },
)

const dayOccupancySchema = new Schema(
  {
    /** `${professionalId}:${scheduledDate}` */
    _id: { type: String, required: true },
    professionalId: { type: String, required: true, index: true },
    scheduledDate: { type: String, required: true },
    slots: { type: [slotEntrySchema], default: [] },
  },
  { timestamps: true },
)

export const DayOccupancy = model('DayOccupancy', dayOccupancySchema)

export function occupancyId(professionalId: string, scheduledDate: string): string {
  return `${professionalId}:${scheduledDate}`
}

/**
 * Atomically reserves an overlapping-free interval for (professionalId, scheduledDate).
 * Works across both standalone MongoDB and replica sets via single-document atomic update.
 */
export async function reserveIntervalAtomic(input: {
  professionalId: string
  scheduledDate: string
  bookingId: string
  startMin: number
  endMin: number
}): Promise<boolean> {
  const _id = occupancyId(input.professionalId, input.scheduledDate)
  try {
    await DayOccupancy.updateOne(
      { _id },
      {
        $setOnInsert: {
          _id,
          professionalId: input.professionalId,
          scheduledDate: input.scheduledDate,
          slots: [],
        },
      },
      { upsert: true },
    )
  } catch (err) {
    const code =
      typeof err === 'object' && err && 'code' in err ? (err as { code?: number }).code : undefined
    if (code !== 11000) throw err
  }

  const updated = await DayOccupancy.findOneAndUpdate(
    {
      _id,
      slots: {
        $not: {
          $elemMatch: {
            startMin: { $lt: input.endMin },
            endMin: { $gt: input.startMin },
          },
        },
      },
    },
    {
      $push: {
        slots: {
          bookingId: input.bookingId,
          startMin: input.startMin,
          endMin: input.endMin,
        },
      },
    },
    { new: true },
  )

  return Boolean(updated)
}

export async function releaseInterval(input: {
  professionalId?: string | null
  scheduledDate: string
  bookingId: string
}): Promise<void> {
  if (!input.professionalId) return
  const _id = occupancyId(input.professionalId, input.scheduledDate)
  await DayOccupancy.updateOne(
    { _id },
    { $pull: { slots: { bookingId: input.bookingId } } },
  )
}

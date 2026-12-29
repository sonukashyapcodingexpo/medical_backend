import { ApiError } from '../../utils/ApiError.js'

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
export type Weekday = (typeof WEEKDAYS)[number]

export type CanonicalAvailabilityWindow = {
  day: Weekday
  from: string
  to: string
  isAvailable?: boolean
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isValidTimeHHMM(value: string): boolean {
  return HHMM_RE.test(value)
}

export function timeToMinutes(value: string): number {
  if (!isValidTimeHHMM(value)) return -1
  const [hh, mm] = value.split(':').map(Number)
  return hh! * 60 + mm!
}

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y!, m! - 1, d!))
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m! - 1 &&
    dt.getUTCDate() === d
  )
}

export function todayInKolkataIso(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970'
  const m = parts.find((p) => p.type === 'month')?.value ?? '01'
  const d = parts.find((p) => p.type === 'day')?.value ?? '01'
  return `${y}-${m}-${d}`
}

export function currentMinutesInKolkata(now = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? '0')
  return hh * 60 + mm
}

export function weekdayForIsoDate(dateStr: string): Weekday {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y!, m! - 1, d!))
  return WEEKDAYS[dt.getUTCDay()]!
}

export function dayNumberToWeekday(dayOfWeek: number): Weekday {
  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
    throw new ApiError(400, 'dayOfWeek must be an integer between 0 and 6', {
      code: 'VALIDATION_ERROR',
    })
  }
  return WEEKDAYS[dayOfWeek]!
}

export function weekdayToDayNumber(day: string): number {
  const normalized = day.trim().slice(0, 3).toLowerCase()
  const idx = WEEKDAYS.findIndex((d) => d.toLowerCase() === normalized)
  return idx >= 0 ? idx : -1
}

export function normalizeWeekday(day: string): Weekday | null {
  const idx = weekdayToDayNumber(day)
  return idx >= 0 ? WEEKDAYS[idx]! : null
}

/** Validates time formatting, ordering, and non-overlapping windows per day. */
export function validateAvailabilityWindows(
  windows: Array<{ day: string; from: string; to: string; isAvailable?: boolean }>,
): CanonicalAvailabilityWindow[] {
  const byDay = new Map<Weekday, Array<{ fromMin: number; toMin: number; isAvailable: boolean; from: string; to: string }>>()
  const normalized: CanonicalAvailabilityWindow[] = []

  for (const w of windows) {
    const day = normalizeWeekday(w.day)
    if (!day) {
      throw new ApiError(400, `Invalid weekday "${w.day}"`, { code: 'VALIDATION_ERROR' })
    }
    const fromMin = timeToMinutes(w.from)
    const toMin = timeToMinutes(w.to)
    if (fromMin < 0 || toMin < 0) {
      throw new ApiError(400, 'Availability times must use 24-hour HH:mm format', {
        code: 'VALIDATION_ERROR',
      })
    }
    if (toMin <= fromMin) {
      throw new ApiError(400, `End time (${w.to}) must be after start time (${w.from}) on ${day}`, {
        code: 'VALIDATION_ERROR',
      })
    }
    const entry = {
      day,
      from: w.from,
      to: w.to,
      isAvailable: w.isAvailable !== false,
    }
    const dayRows = byDay.get(day) ?? []
    if (entry.isAvailable) {
      for (const existing of dayRows) {
        if (existing.isAvailable && fromMin < existing.toMin && toMin > existing.fromMin) {
          throw new ApiError(
            400,
            `Overlapping availability window on ${day}: ${w.from}-${w.to} overlaps ${existing.from}-${existing.to}`,
            { code: 'VALIDATION_ERROR' },
          )
        }
      }
    }
    dayRows.push({ fromMin, toMin, isAvailable: entry.isAvailable, from: w.from, to: w.to })
    byDay.set(day, dayRows)
    normalized.push(entry)
  }

  return normalized
}

export function isSlotWithinAvailability(
  availability: Array<{ day: string; from: string; to: string; isAvailable?: boolean }> | undefined,
  scheduledDate: string,
  slotStart: string,
  slotEnd: string,
): boolean {
  if (!availability || availability.length === 0) return true
  const weekday = weekdayForIsoDate(scheduledDate)
  const startMin = timeToMinutes(slotStart)
  const endMin = timeToMinutes(slotEnd)
  if (startMin < 0 || endMin <= startMin) return false

  return availability.some((w) => {
    if (w.isAvailable === false) return false
    if (normalizeWeekday(w.day) !== weekday) return false
    const fromMin = timeToMinutes(w.from)
    const toMin = timeToMinutes(w.to)
    return fromMin >= 0 && toMin > fromMin && startMin >= fromMin && endMin <= toMin
  })
}

export function assertValidAppointmentDateTime(
  scheduledDate: string,
  slotStart: string,
  slotEnd: string,
  opts?: {
    now?: Date
    minLeadMinutes?: number
    maxHorizonDays?: number
    skipPastCheck?: boolean
  },
): void {
  if (!isValidIsoDate(scheduledDate)) {
    throw new ApiError(400, 'scheduledDate must be a valid calendar date (YYYY-MM-DD)', {
      code: 'VALIDATION_ERROR',
    })
  }
  const startMin = timeToMinutes(slotStart)
  const endMin = timeToMinutes(slotEnd)
  if (startMin < 0 || endMin < 0) {
    throw new ApiError(400, 'Slot times must be valid 24-hour times (00:00–23:59)', {
      code: 'VALIDATION_ERROR',
    })
  }
  if (endMin <= startMin) {
    throw new ApiError(400, 'scheduledSlotEnd must be after scheduledSlotStart', {
      code: 'VALIDATION_ERROR',
    })
  }

  if (opts?.skipPastCheck) return

  const now = opts?.now ?? new Date()
  const maxHorizonDays = opts?.maxHorizonDays ?? 90
  const minLeadMinutes = opts?.minLeadMinutes ?? 0

  const startMs = Date.parse(`${scheduledDate}T${slotStart}:00+05:30`)
  const nowMs = now.getTime()
  const todayIso = todayInKolkataIso(now)

  if (scheduledDate < todayIso) {
    throw new ApiError(400, 'Appointment date cannot be in the past', {
      code: 'DATE_IN_PAST',
    })
  }

  if (startMs < nowMs + minLeadMinutes * 60_000) {
    throw new ApiError(400, 'Appointment time must be in the future', {
      code: 'SLOT_IN_PAST',
    })
  }

  const maxMs = nowMs + maxHorizonDays * 24 * 60 * 60 * 1000
  if (startMs > maxMs) {
    throw new ApiError(
      400,
      `Appointment date must be within the next ${maxHorizonDays} days`,
      { code: 'DATE_OUT_OF_HORIZON' },
    )
  }
}

export function generateAvailableSlotsForDate(
  availability: Array<{ day: string; from: string; to: string; isAvailable?: boolean }> | undefined,
  scheduledDate: string,
  slotMinutes = 30,
  bookedIntervals: Array<{ startMin: number; endMin: number }> = [],
  now = new Date(),
): Array<{ start: string; end: string }> {
  if (!isValidIsoDate(scheduledDate) || !availability?.length) return []
  const weekday = weekdayForIsoDate(scheduledDate)
  const todayIso = todayInKolkataIso(now)
  const nowMin = scheduledDate === todayIso ? currentMinutesInKolkata(now) : -1
  const out: Array<{ start: string; end: string }> = []

  const step = Math.max(15, Math.min(slotMinutes, 120))
  for (const w of availability) {
    if (w.isAvailable === false || normalizeWeekday(w.day) !== weekday) continue
    const fromMin = timeToMinutes(w.from)
    const toMin = timeToMinutes(w.to)
    if (fromMin < 0 || toMin <= fromMin) continue
    for (let t = fromMin; t + step <= toMin; t += step) {
      const endT = t + step
      if (scheduledDate < todayIso || (scheduledDate === todayIso && t <= nowMin)) continue
      const conflicts = bookedIntervals.some((b) => t < b.endMin && endT > b.startMin)
      if (conflicts) continue
      const fmt = (m: number) =>
        `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
      out.push({ start: fmt(t), end: fmt(endT) })
    }
  }
  return out
}

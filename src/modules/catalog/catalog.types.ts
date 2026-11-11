export const CATALOG_KINDS = [
  'nursing',
  'doctor_home',
  'video_consult',
  'clinic_visit',
  'on_call',
  'physiotherapy',
  'diagnostics',
  'caregiver',
  'equipment',
  'banner',
] as const

export type CatalogKind = (typeof CATALOG_KINDS)[number]

export const DOCTOR_MODES = ['on_call', 'video', 'home_visit', 'clinic_visit'] as const
export type DoctorMode = (typeof DOCTOR_MODES)[number]

export const PRICE_STATUSES = ['demo', 'confirmed'] as const
export type PriceStatus = (typeof PRICE_STATUSES)[number]

export const DELHI_NCR_AREAS = [
  'East Delhi',
  'West Delhi',
  'North Delhi',
  'South Delhi',
  'Noida',
  'Greater Noida',
  'Ghaziabad',
] as const

export type DelhiNcrArea = (typeof DELHI_NCR_AREAS)[number]

export const RENTAL_DURATION_IDS = ['24h', '7d', '30d'] as const
export type RentalDurationId = (typeof RENTAL_DURATION_IDS)[number]

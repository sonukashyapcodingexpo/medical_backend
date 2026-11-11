/** Fields that must never appear on patient-facing professional payloads. */
export const PROFESSIONAL_PII_KEYS = [
  'phone',
  'personalPhone',
  'mobile',
  'email',
  'passwordHash',
  'accountUserId',
  'applicationId',
  'pan',
  'governmentId',
  'bankAccount',
  'aadhaar',
] as const

export function sanitizePublicProfessional<T extends Record<string, unknown>>(raw: T): T {
  const out = { ...raw }
  for (const key of PROFESSIONAL_PII_KEYS) {
    delete out[key]
  }
  return out
}

export function assertNoProfessionalPii(payload: unknown): void {
  const json = JSON.stringify(payload)
  for (const key of PROFESSIONAL_PII_KEYS) {
    // Only flag if the key appears as a JSON property name.
    if (new RegExp(`"${key}"\\s*:`).test(json)) {
      throw new Error(`Professional PII key leaked in public payload: ${key}`)
    }
  }
}

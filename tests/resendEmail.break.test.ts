import { describe, expect, it } from 'vitest'

/** Guard: Resend from-address must look usable. */
export function validateEmailFrom(from: string): string | null {
  const v = from.trim()
  if (!v) return 'EMAIL_FROM required'
  if (!v.includes('@')) return 'EMAIL_FROM must include an email address'
  return null
}

describe('Resend email — human break', () => {
  it('rejects empty / invalid from', () => {
    expect(validateEmailFrom('')).toBeTruthy()
    expect(validateEmailFrom('HealthHome')).toBeTruthy()
    expect(validateEmailFrom('HealthHome <onboarding@resend.dev>')).toBeNull()
    expect(validateEmailFrom('noreply@healthhome.care')).toBeNull()
  })
})

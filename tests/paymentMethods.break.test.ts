import { describe, expect, it } from 'vitest'

/** Guard: never store full PAN; only last4 for cards. */
export function assertSafeCardPayload(input: {
  type: string
  last4?: string
  pan?: string
  cardNumber?: string
}): string | null {
  if (input.pan || input.cardNumber) return 'FULL_PAN_FORBIDDEN'
  if (input.type === 'card' && (!input.last4 || input.last4.length !== 4)) {
    return 'CARD_LAST4_REQUIRED'
  }
  return null
}

export function assertUpiPayload(input: { type: string; upiId?: string }): string | null {
  if (input.type === 'upi' && !input.upiId?.trim()) return 'UPI_REQUIRED'
  return null
}

describe('Payment methods — human break', () => {
  it('rejects empty body / full PAN / missing UPI', () => {
    expect(assertSafeCardPayload({ type: 'card', pan: '4111111111111111' })).toBeTruthy()
    expect(assertSafeCardPayload({ type: 'card', last4: '4242' })).toBeNull()
    expect(assertUpiPayload({ type: 'upi' })).toBeTruthy()
    expect(assertUpiPayload({ type: 'upi', upiId: 'alex@okaxis' })).toBeNull()
  })
})

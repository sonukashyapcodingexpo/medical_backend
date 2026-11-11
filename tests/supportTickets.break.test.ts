import { describe, expect, it } from 'vitest'

/** Guard: subject/body min length; tickets are owner-scoped. */
export function assertTicketPayload(input: {
  subject?: string
  body?: string
}): string | null {
  if (!input.subject || input.subject.trim().length < 3) return 'SUBJECT_REQUIRED'
  if (!input.body || input.body.trim().length < 5) return 'BODY_REQUIRED'
  return null
}

export function assertTicketOwner(ticketUserId: string, requesterId: string): string | null {
  if (ticketUserId !== requesterId) return 'FORBIDDEN_WRONG_OWNER'
  return null
}

describe('Support tickets — human break', () => {
  it('rejects empty body and wrong owner', () => {
    expect(assertTicketPayload({})).toBeTruthy()
    expect(assertTicketPayload({ subject: 'Hi', body: 'Help me please' })).toBeTruthy()
    expect(
      assertTicketPayload({ subject: 'Booking help', body: 'Need reschedule' }),
    ).toBeNull()
    expect(assertTicketOwner('user-a', 'user-b')).toBeTruthy()
    expect(assertTicketOwner('user-a', 'user-a')).toBeNull()
  })
})

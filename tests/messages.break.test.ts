import { describe, expect, it } from 'vitest'

/** Guard: only participants may read/post; empty body rejected. */
export function assertMessageBody(body: string | undefined): string | null {
  if (!body || !body.trim()) return 'BODY_REQUIRED'
  if (body.trim().length > 4000) return 'BODY_TOO_LONG'
  return null
}

export function assertThreadParticipant(
  participantIds: string[],
  userId: string,
): string | null {
  if (!participantIds.map(String).includes(userId)) return 'FORBIDDEN_NOT_PARTICIPANT'
  return null
}

describe('Messages — human break', () => {
  it('rejects empty body and wrong owner', () => {
    expect(assertMessageBody('')).toBeTruthy()
    expect(assertMessageBody('   ')).toBeTruthy()
    expect(assertMessageBody('hello')).toBeNull()
    expect(assertThreadParticipant(['a', 'b'], 'c')).toBeTruthy()
    expect(assertThreadParticipant(['a', 'b'], 'a')).toBeNull()
  })
})

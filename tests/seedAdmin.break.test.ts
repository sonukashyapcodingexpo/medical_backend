import { describe, expect, it } from 'vitest'
import { validateAdminSeedInput } from '../src/scripts/seedAdmin.js'

describe('Item 18 seedAdmin — human break', () => {
  it('rejects garbage email / short password / blank name', () => {
    expect(
      validateAdminSeedInput({ email: '', password: 'longenough', name: 'Admin' }),
    ).toBeTruthy()
    expect(
      validateAdminSeedInput({ email: 'not-email', password: 'longenough', name: 'Admin' }),
    ).toBeTruthy()
    expect(
      validateAdminSeedInput({ email: 'a@b.co', password: 'short', name: 'Admin' }),
    ).toBeTruthy()
    expect(
      validateAdminSeedInput({ email: 'a@b.co', password: 'longenough', name: ' ' }),
    ).toBeTruthy()
  })

  it('accepts minimal valid admin seed', () => {
    expect(
      validateAdminSeedInput({
        email: 'admin@healthhome.care',
        password: 'HealthHome-Admin1',
        name: 'Ops Admin',
      }),
    ).toBeNull()
  })
})

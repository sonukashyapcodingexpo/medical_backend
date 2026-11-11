import { describe, expect, it } from 'vitest'
import { signCloudinaryParams } from '../src/modules/storage/objectStorage.js'

describe('Cloudinary storage — human break', () => {
  it('signs sorted params with api secret (SHA-1)', () => {
    const signature = signCloudinaryParams(
      { folder: 'healthhome/applications', public_id: 'doc1', timestamp: 1700000000 },
      'secret',
    )
    expect(signature).toMatch(/^[a-f0-9]{40}$/)
    expect(
      signCloudinaryParams(
        { timestamp: 1700000000, public_id: 'doc1', folder: 'healthhome/applications' },
        'secret',
      ),
    ).toBe(signature)
  })

  it('changes signature when secret changes', () => {
    const a = signCloudinaryParams({ timestamp: 1, public_id: 'x' }, 'a')
    const b = signCloudinaryParams({ timestamp: 1, public_id: 'x' }, 'b')
    expect(a).not.toBe(b)
  })
})

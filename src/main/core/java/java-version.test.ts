import { describe, expect, it } from 'vitest'
import { normalizeJavaMajor } from './java-version'

describe('normalizeJavaMajor', () => {
  it('バージョンごとに入れる Java を決める', () => {
    expect(normalizeJavaMajor(undefined)).toBe(8)
    expect(normalizeJavaMajor(8)).toBe(8)
    expect(normalizeJavaMajor(16)).toBe(17)
    expect(normalizeJavaMajor(17)).toBe(17)
    expect(normalizeJavaMajor(21)).toBe(21)
    expect(normalizeJavaMajor(25)).toBe(25)
  })
})

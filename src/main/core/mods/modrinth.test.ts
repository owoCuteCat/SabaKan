import { describe, expect, it } from 'vitest'
import { isClientOnly, pickUpdate, pickVersion, type MrProject, type MrVersion } from './modrinth'

function version(id: string, type: MrVersion['version_type'], date: string): MrVersion {
  return {
    id,
    project_id: 'p',
    name: id,
    version_number: id,
    version_type: type,
    game_versions: ['1.21.1'],
    loaders: ['fabric'],
    date_published: `2026-${date}T00:00:00Z`,
    dependencies: [],
    files: []
  } as MrVersion
}

const r1 = version('r1', 'release', '01-01')
const r2 = version('r2', 'release', '03-01')
const b1 = version('b1', 'beta', '05-01')
const a1 = version('a1', 'alpha', '06-01')

describe('pickVersion', () => {
  it('prefers the newest release, then beta, then alpha', () => {
    expect(pickVersion([r1, b1, r2, a1])?.id).toBe('r2')
    expect(pickVersion([b1, a1])?.id).toBe('b1')
    expect(pickVersion([a1])?.id).toBe('a1')
    expect(pickVersion([])).toBeUndefined()
  })
})

describe('pickUpdate', () => {
  it('takes a newer version that is just as stable', () => {
    expect(pickUpdate(r1, r2)?.id).toBe('r2')
    expect(pickUpdate(b1, a1)).toBeUndefined()
  })
  it('does not move a release to a beta', () => {
    expect(pickUpdate(r1, b1, [b1, r2, r1])?.id).toBe('r2')
    expect(pickUpdate(r2, b1, [b1, r2, r1])).toBeUndefined()
  })
  it('lets a beta move to a newer release or beta', () => {
    const b2 = version('b2', 'beta', '07-01')
    const r3 = version('r3', 'release', '08-01')
    expect(pickUpdate(b1, b2)?.id).toBe('b2')
    expect(pickUpdate(b1, r3)?.id).toBe('r3')
  })
  it('ignores the same or an older version', () => {
    expect(pickUpdate(r2, r2)).toBeUndefined()
    expect(pickUpdate(r2, r1)).toBeUndefined()
  })
})

describe('isClientOnly', () => {
  it('is true only when the server side is unsupported', () => {
    const project = (server_side: MrProject['server_side']): MrProject =>
      ({ server_side, client_side: 'required' }) as MrProject
    expect(isClientOnly(project('unsupported'))).toBe(true)
    expect(isClientOnly(project('optional'))).toBe(false)
    expect(isClientOnly(project('required'))).toBe(false)
  })
})

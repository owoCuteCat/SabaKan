import { existsSync } from 'fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withZip, writeZip } from '../zip'
import { isModFileName, ModManager, safeJarName, type ModServer } from './mod-manager'

// テストでは Modrinth に問い合わせない（jar の中身だけで判断する）
vi.mock('./modrinth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./modrinth')>()),
  versionsByHash: vi.fn(async () => ({})),
  getProjects: vi.fn(async () => [])
}))

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sabakan-mods-'))
  await mkdir(join(dir, 'mods'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

/** fabric.mod.json だけが入った jar を作る */
async function fabricJar(
  file: string,
  id: string,
  name: string,
  extra: Record<string, unknown> = {},
  folder = join(dir, 'mods')
): Promise<string> {
  const json = JSON.stringify({ schemaVersion: 1, id, name, version: '1.0.0', ...extra })
  const path = join(folder, file)
  await writeFile(path, writeZip([{ name: 'fabric.mod.json', data: json }]))
  return path
}

const server = (keep?: string[]): ModServer => ({
  dir,
  type: 'fabric',
  mcVersion: '1.21.1',
  keep
})

describe('isModFileName', () => {
  it('accepts jars and disabled jars', () => {
    expect(isModFileName('lithium-0.15.0.jar')).toBe(true)
    expect(isModFileName('sodium.jar.disabled')).toBe(true)
  })
  it('rejects other files and unsafe names', () => {
    expect(isModFileName('readme.txt')).toBe(false)
    expect(isModFileName('../evil.jar')).toBe(false)
    expect(isModFileName('a\u0001b.jar')).toBe(false)
  })
})

describe('safeJarName', () => {
  it('keeps a normal name', () => {
    expect(safeJarName('fabric-api-0.100.0.jar')).toBe('fabric-api-0.100.0.jar')
  })
  it('drops folders and bad characters, and adds .jar', () => {
    expect(safeJarName('../../x:y.jar')).toBe('x_y.jar')
    expect(safeJarName('mod')).toBe('mod.jar')
  })
})

describe('ModManager', () => {
  it('scans jars and reads their names', async () => {
    await fabricJar('a.jar', 'alpha', 'Alpha')
    await fabricJar('b.jar.disabled', 'beta', 'Beta')
    await writeFile(join(dir, 'mods', 'notes.txt'), 'x')
    const mods = await new ModManager().scan(dir)
    expect(mods.map((m) => [m.file, m.enabled, m.jar.modId])).toEqual([
      ['a.jar', true, 'alpha'],
      ['b.jar.disabled', false, 'beta']
    ])
  })

  it('re-enables a disabled dependency instead of downloading it again', async () => {
    await fabricJar('fabric-api.jar.disabled', 'fabric-api', 'Fabric API')
    const result = await new ModManager().installByModId(
      { dir, type: 'fabric', mcVersion: '1.21.1' },
      'fabric-api'
    )
    expect(result).toEqual({ installed: ['Fabric API'], skippedClientOnly: [] })
    expect(existsSync(join(dir, 'mods', 'fabric-api.jar'))).toBe(true)
    expect(existsSync(join(dir, 'mods', 'fabric-api.jar.disabled'))).toBe(false)
  })

  it('toggles a mod with the .disabled suffix', async () => {
    await fabricJar('c.jar', 'gamma', 'Gamma')
    const manager = new ModManager()
    await manager.setEnabled(dir, 'c.jar', false)
    expect(existsSync(join(dir, 'mods', 'c.jar.disabled'))).toBe(true)
    await manager.setEnabled(dir, 'c.jar.disabled', true)
    expect(existsSync(join(dir, 'mods', 'c.jar'))).toBe(true)
  })

  it('adds jars but leaves out client-only ones unless forced', async () => {
    const src = join(dir, 'downloads')
    await mkdir(src)
    const normal = await fabricJar('chunky.jar', 'chunky', 'Chunky', {}, src)
    const client = await fabricJar('sodium.jar', 'sodium', 'Sodium', { environment: 'client' }, src)
    const manager = new ModManager()

    const result = await manager.addFiles(server(), [normal, client])
    expect(result.added).toEqual(['chunky.jar'])
    expect(result.skippedClientOnly).toEqual([{ name: 'Sodium', path: client }])
    expect(result.kept).toEqual([])
    expect(existsSync(join(dir, 'mods', 'sodium.jar'))).toBe(false)

    const forced = await manager.addFiles(server(), [client], true)
    expect(forced.added).toEqual(['sodium.jar'])
    expect(forced.kept).toHaveLength(1)
  })

  it('disables client-only mods, except the ones the player chose to keep', async () => {
    await fabricJar('sodium.jar', 'sodium', 'Sodium', { environment: 'client' })
    await fabricJar('iris.jar', 'iris', 'Iris')
    await fabricJar('chunky.jar', 'chunky', 'Chunky')
    const manager = new ModManager()
    const iris = (await manager.scan(dir)).find((m) => m.file === 'iris.jar')!

    const { names } = await manager.disableClientOnly(server([iris.sha1]), false)
    expect(names).toEqual(['Sodium'])
    expect(existsSync(join(dir, 'mods', 'sodium.jar.disabled'))).toBe(true)
    expect(existsSync(join(dir, 'mods', 'iris.jar'))).toBe(true)
    expect(existsSync(join(dir, 'mods', 'chunky.jar'))).toBe(true)
  })

  it('finds missing required mods before starting', async () => {
    await fabricJar('chunky.jar', 'chunky', 'Chunky', {
      depends: { fabricloader: '*', minecraft: '*', fabric: '*', 'cloth-config': '*' }
    })
    await fabricJar('ledger.jar', 'ledger', 'Ledger', { depends: { 'fabric-api': '*' } })
    await fabricJar('cloth.jar.disabled', 'cloth-config', 'Cloth Config')
    // 起動するときに無効にするクライアント専用 Mod の前提は数えない
    await fabricJar('sodium.jar', 'sodium', 'Sodium', { depends: { 'sodium-lib': '*' } })

    const missing = await new ModManager().missingDependencies(server())
    expect(missing).toEqual([
      { modId: 'fabric-api', requiredBy: ['Chunky', 'Ledger'], disabled: false },
      { modId: 'cloth-config', requiredBy: ['Chunky'], disabled: true }
    ])
  })

  it('has no missing mods when everything is there', async () => {
    await fabricJar('chunky.jar', 'chunky', 'Chunky', { depends: { 'fabric-api': '*' } })
    await fabricJar('api.jar', 'fabric-api', 'Fabric API', { provides: ['fabric'] })
    expect(await new ModManager().missingDependencies(server())).toEqual([])
  })

  it('zips the enabled mods with a readme', async () => {
    await fabricJar('chunky.jar', 'chunky', 'Chunky')
    await fabricJar('old.jar.disabled', 'old', 'Old')
    const dest = join(dir, 'friends.zip')
    const result = await new ModManager().zipMods(server(), dest, {
      name: 'README.txt',
      text: 'hello'
    })
    expect(result).toEqual({ count: 1, skipped: [] })
    const names = await withZip(dest, async (zip) => zip.names().sort())
    expect(names).toEqual(['README.txt', 'mods/chunky.jar'])
    // 作業用のフォルダは残らない
    const leftovers = (await readdir(dir)).filter((f) => f.startsWith('.sabakan-zip-'))
    expect(leftovers).toEqual([])
  })
})

import { existsSync } from 'fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withZip, writeZip } from '../zip'
import {
  buildFriendPack,
  importServerPack,
  installMrpack,
  isAllowedDownload,
  isSafePackPath,
  packTarget,
  parseMrpackIndex,
  readMrpack,
  serverFiles
} from './packs'
import type { MrVersion } from './modrinth'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sabakan-pack-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const index = (files: unknown[] = [], deps: Record<string, string> = {}): string =>
  JSON.stringify({
    formatVersion: 1,
    game: 'minecraft',
    name: 'Test Pack',
    files,
    dependencies: { minecraft: '1.21.1', 'fabric-loader': '0.16.0', ...deps }
  })

describe('packs', () => {
  it('危ないパスとダウンロード先を見分ける', () => {
    expect(isSafePackPath('mods/a.jar')).toBe(true)
    expect(isSafePackPath('../a.jar')).toBe(false)
    expect(isSafePackPath('mods/../../a.jar')).toBe(false)
    expect(isSafePackPath('C:/Windows/a')).toBe(false)
    expect(isSafePackPath('mods\\a.jar')).toBe(false)
    expect(isSafePackPath('/etc/passwd')).toBe(false)
    expect(isAllowedDownload('https://cdn.modrinth.com/data/a.jar')).toBe(true)
    expect(isAllowedDownload('http://cdn.modrinth.com/data/a.jar')).toBe(false)
    expect(isAllowedDownload('https://evil.example.com/a.jar')).toBe(false)
  })

  it('依存関係からサーバーの種類を決める', () => {
    expect(packTarget({ minecraft: '1.21.1', 'fabric-loader': '0.16.0' })).toEqual({
      type: 'fabric',
      mcVersion: '1.21.1',
      loaderVersion: '0.16.0'
    })
    expect(packTarget({ minecraft: '1.20.1', forge: '47.2.0' }).type).toBe('forge')
    expect(packTarget({ minecraft: '1.21.1', neoforge: '21.1.77' }).type).toBe('neoforge')
    expect(packTarget({ minecraft: '1.21.1' }).type).toBe('vanilla')
    expect(() => packTarget({ minecraft: '1.21.1', 'quilt-loader': '0.26' })).toThrow()
  })

  it('おかしなパスを含むパックは読まない', () => {
    expect(() =>
      parseMrpackIndex(index([{ path: '../evil.jar', hashes: {}, downloads: [] }]))
    ).toThrow()
  })

  it('クライアント専用のファイルはサーバーに入れない', () => {
    const parsed = parseMrpackIndex(
      index([
        { path: 'mods/a.jar', hashes: { sha1: 'x' }, downloads: [], env: { server: 'required' } },
        {
          path: 'mods/b.jar',
          hashes: { sha1: 'y' },
          downloads: [],
          env: { server: 'unsupported' }
        },
        { path: 'mods/c.jar', hashes: { sha1: 'z' }, downloads: [] }
      ])
    )
    expect(serverFiles(parsed).map((f) => f.path)).toEqual(['mods/a.jar', 'mods/c.jar'])
  })

  it('overrides と server-overrides を展開する（後のほうが優先）', async () => {
    const pack = join(dir, 'p.mrpack')
    await writeFile(
      pack,
      writeZip([
        { name: 'modrinth.index.json', data: index() },
        { name: 'overrides/config/a.toml', data: 'client' },
        { name: 'overrides/config/b.toml', data: 'b' },
        { name: 'server-overrides/config/a.toml', data: 'server' }
      ])
    )
    const parsed = await readMrpack(pack)
    expect(parsed.name).toBe('Test Pack')
    const server = join(dir, 'server')
    await mkdir(server)
    await installMrpack(pack, parsed, server, () => undefined)
    expect(await readFile(join(server, 'config', 'a.toml'), 'utf8')).toBe('server')
    expect(await readFile(join(server, 'config', 'b.toml'), 'utf8')).toBe('b')
  })

  it('友達用パックには、サーバー専用の Mod を入れない', async () => {
    const version = (id: string, sha1: string): MrVersion => ({
      id,
      project_id: `p-${id}`,
      version_number: '1',
      version_type: 'release',
      game_versions: ['1.21.1'],
      loaders: ['fabric'],
      dependencies: [],
      date_published: '2026-01-01',
      files: [
        {
          url: `https://cdn.modrinth.com/data/${id}.jar`,
          filename: `${id}.jar`,
          primary: true,
          size: 10,
          hashes: { sha1, sha512: `${sha1}512` }
        }
      ]
    })
    const buffer = buildFriendPack({
      name: 'My Server',
      mcVersion: '1.21.1',
      type: 'fabric',
      loaderVersion: '0.16.0',
      mods: [
        { version: version('api', 'h1'), sha1: 'h1', size: 10 },
        {
          version: version('srv', 'h2'),
          project: { client_side: 'unsupported' } as never,
          sha1: 'h2',
          size: 10
        }
      ]
    })
    const file = join(dir, 'friend.mrpack')
    await writeFile(file, buffer)
    const parsed = await readMrpack(file)
    expect(parsed.files.map((f) => f.path)).toEqual(['mods/api.jar'])
    expect(parsed.dependencies).toEqual({ minecraft: '1.21.1', 'fabric-loader': '0.16.0' })
    await withZip(file, async (zip) => expect(zip.names()).toEqual(['modrinth.index.json']))
  })

  it('サーバーパック（1つのフォルダに入った zip）の mods と config を取り込む', async () => {
    const zip = join(dir, 'pack.zip')
    await writeFile(
      zip,
      writeZip([
        { name: 'MyPack-Server/mods/a.jar', data: 'jar' },
        { name: 'MyPack-Server/config/a.toml', data: 'cfg' },
        { name: 'MyPack-Server/world/level.dat', data: 'world' },
        { name: 'MyPack-Server/start.bat', data: 'java -jar' }
      ])
    )
    const server = join(dir, 'server')
    await mkdir(server)
    const result = await importServerPack(zip, server)
    expect(result).toEqual({ mods: 1, folders: ['config', 'mods'] })
    expect(existsSync(join(server, 'mods', 'a.jar'))).toBe(true)
    expect(existsSync(join(server, 'world'))).toBe(false)
    expect(existsSync(join(server, 'start.bat'))).toBe(false)
  })
})

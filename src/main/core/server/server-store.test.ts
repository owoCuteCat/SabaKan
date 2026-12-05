import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ServerMeta } from '../../../shared/servers'
import {
  createUniqueDir,
  folderSlug,
  isSafeRelativePath,
  readMeta,
  readServerProperties,
  scanServers,
  writeMeta
} from './server-store'

const temps: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sabakan-test-'))
  temps.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const meta: ServerMeta = {
  schemaVersion: 1,
  id: 'abc',
  name: 'みんなのサバイバル',
  type: 'vanilla',
  mcVersion: '1.21.4',
  javaMajor: 21,
  memoryMB: { min: 1024, max: 4096 },
  extraJvmArgs: [],
  createdAt: '2026-12-05T00:00:00.000Z'
}

describe('folderSlug', () => {
  it('半角英数字とハイフンにする', () => {
    expect(folderSlug('My Server!')).toBe('my-server')
    expect(folderSlug('Ｓｕｒｖｉｖａｌ　２')).toBe('survival-2')
  })

  it('日本語だけの名前や予約語は "server"', () => {
    expect(folderSlug('みんなのサバイバル')).toBe('server')
    expect(folderSlug('CON')).toBe('server')
    expect(folderSlug('../..')).toBe('server')
  })

  it('長すぎる名前は切る', () => {
    expect(folderSlug('a'.repeat(100)).length).toBe(32)
  })
})

describe('createUniqueDir', () => {
  it('同じ名前があれば番号を付ける', async () => {
    const root = tempDir()
    expect(await createUniqueDir(root, 'server')).toBe(join(root, 'server'))
    expect(await createUniqueDir(root, 'server')).toBe(join(root, 'server-2'))
    expect(await createUniqueDir(root, 'server')).toBe(join(root, 'server-3'))
  })
})

describe('meta と scanServers', () => {
  it('書いて読み直せる', async () => {
    const dir = tempDir()
    await writeMeta(dir, meta)
    expect(await readMeta(dir)).toEqual(meta)
  })

  it('壊れた sabakan.json や関係ないフォルダは無視する', async () => {
    const root = tempDir()
    const good = await createUniqueDir(root, 'good')
    await writeMeta(good, meta)
    const broken = await createUniqueDir(root, 'broken')
    writeFileSync(join(broken, 'sabakan.json'), '{"schemaVersion":1,"id":5}')
    await createUniqueDir(root, 'empty')
    expect(await scanServers(root)).toEqual([{ dir: good, meta }])
  })

  it('Mod ローダーの起動方法も読み書きでき、危ないパスは受け付けない', async () => {
    const dir = tempDir()
    const forge: ServerMeta = {
      ...meta,
      type: 'forge',
      loaderVersion: '47.4.28',
      launch: {
        kind: 'argfile',
        path: 'libraries/net/minecraftforge/forge/1.20.1-47.4.28/win_args.txt'
      }
    }
    await writeMeta(dir, forge)
    expect(await readMeta(dir)).toEqual(forge)
    await writeMeta(dir, { ...forge, launch: { kind: 'jar', path: '../../evil.jar' } })
    expect(await readMeta(dir)).toBeNull()
  })

  it('「使う」と決めた Mod の一覧は SHA-1 だけを残す', async () => {
    const dir = tempDir()
    const sha1 = 'a'.repeat(40)
    await writeMeta(dir, { ...meta, keepMods: [sha1] })
    expect((await readMeta(dir))?.keepMods).toEqual([sha1])
    await writeMeta(dir, { ...meta, keepMods: ['../evil'] })
    const read = await readMeta(dir)
    expect(read).not.toBeNull()
    expect(read?.keepMods).toBeUndefined()
  })

  it('置き場がなければ空', async () => {
    expect(await scanServers(join(tempDir(), 'missing'))).toEqual([])
  })
})

describe('readServerProperties', () => {
  it('ポートと最大人数を読む', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'server.properties'), 'server-port=25570\nmax-players=8\n')
    expect(readServerProperties(dir)).toEqual({ port: 25570, maxPlayers: 8 })
  })

  it('ファイルがない・値がおかしいときは初期値', () => {
    const dir = tempDir()
    expect(readServerProperties(dir)).toEqual({ port: 25565 })
    writeFileSync(join(dir, 'server.properties'), 'server-port=abc\n')
    expect(readServerProperties(dir).port).toBe(25565)
  })
})

describe('isSafeRelativePath', () => {
  it('サーバーフォルダの中を指す相対パスだけを通す', () => {
    expect(isSafeRelativePath('server.jar')).toBe(true)
    expect(isSafeRelativePath('libraries/net/neoforged/neoforge/21.1.77/win_args.txt')).toBe(true)
    expect(isSafeRelativePath('../server.jar')).toBe(false)
    expect(isSafeRelativePath('/abs/server.jar')).toBe(false)
    expect(isSafeRelativePath('C:/abs/server.jar')).toBe(false)
    expect(isSafeRelativePath('a//b.jar')).toBe(false)
    expect(isSafeRelativePath('a/./b.jar')).toBe(false)
    expect(isSafeRelativePath('a,b.jar')).toBe(false)
  })
})

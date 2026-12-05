import { mkdtempSync, readFileSync, rmSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ServerMeta } from '../../../shared/servers'
import { buildLaunchArgs, writeInitialFiles } from './launch'
import { parseProperties } from './properties'

const meta: ServerMeta = {
  schemaVersion: 1,
  id: 'abc',
  name: 'test',
  type: 'vanilla',
  mcVersion: '1.16.5',
  javaMajor: 8,
  memoryMB: { min: 1024, max: 4096 },
  extraJvmArgs: ['-Dlog4j.configurationFile=log4j2_112-116.xml'],
  createdAt: '2026-12-05T00:00:00.000Z'
}

describe('buildLaunchArgs', () => {
  it('メモリ・文字コード・追加引数・jar の順に並べる', () => {
    expect(buildLaunchArgs(meta)).toEqual([
      '-Xms1024M',
      '-Xmx4096M',
      '-Dfile.encoding=UTF-8',
      '-Dstdout.encoding=UTF-8',
      '-Dstderr.encoding=UTF-8',
      '-Dlog4j.configurationFile=log4j2_112-116.xml',
      '-jar',
      'server.jar',
      'nogui'
    ])
  })

  it('Forge / NeoForge は win_args.txt を @ で渡す', () => {
    const args = buildLaunchArgs({
      ...meta,
      type: 'forge',
      extraJvmArgs: [],
      launch: {
        kind: 'argfile',
        path: 'libraries/net/minecraftforge/forge/1.20.1-47.4.28/win_args.txt'
      }
    })
    expect(args.slice(-2)).toEqual([
      '@libraries/net/minecraftforge/forge/1.20.1-47.4.28/win_args.txt',
      'nogui'
    ])
  })

  it('Fabric は起動用の jar を使う', () => {
    const args = buildLaunchArgs({
      ...meta,
      type: 'fabric',
      launch: { kind: 'jar', path: 'fabric-server-launch.jar' }
    })
    expect(args.slice(-3)).toEqual(['-jar', 'fabric-server-launch.jar', 'nogui'])
  })

  it('最小メモリが最大を超えないようにする', () => {
    const args = buildLaunchArgs({ ...meta, memoryMB: { min: 2048, max: 1024 } })
    expect(args.slice(0, 2)).toEqual(['-Xms1024M', '-Xmx1024M'])
  })
})

describe('writeInitialFiles', () => {
  const temps: string[] = []
  afterEach(() => {
    for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true })
  })

  it('EULA・設定・ホワイトリスト・OP を書く', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sabakan-test-'))
    temps.push(dir)
    await writeInitialFiles(dir, {
      name: 'みんなの鯖',
      owner: { id: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Notch' },
      whitelist: true,
      agreedAt: new Date('2026-12-05T00:00:00Z')
    })

    expect(readFileSync(join(dir, 'eula.txt'), 'utf8')).toMatch(/^eula=true$/m)
    const props = parseProperties(readFileSync(join(dir, 'server.properties'), 'utf8'))
    expect(props.get('motd')).toBe('みんなの鯖')
    expect(props.get('white-list')).toBe('true')
    expect(JSON.parse(readFileSync(join(dir, 'whitelist.json'), 'utf8'))).toEqual([
      { uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Notch' }
    ])
    expect(JSON.parse(readFileSync(join(dir, 'ops.json'), 'utf8'))[0]).toMatchObject({
      name: 'Notch',
      level: 4
    })
  })

  it('持ち主がいなければホワイトリスト・OP は作らない', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sabakan-test-'))
    temps.push(dir)
    await writeInitialFiles(dir, {
      name: 'x',
      owner: null,
      whitelist: false,
      agreedAt: new Date()
    })
    expect(existsSync(join(dir, 'whitelist.json'))).toBe(false)
    expect(existsSync(join(dir, 'ops.json'))).toBe(false)
    const props = parseProperties(readFileSync(join(dir, 'server.properties'), 'utf8'))
    expect(props.get('white-list')).toBe('false')
  })
})

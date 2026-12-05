import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import type { GameVersion } from '../../../shared/servers'
import { fabricVersions, latestStable } from './fabric'
import { findForgeLaunchTarget, forgeVersionFor, forgeVersions } from './forge'
import { assertSafeVersion, pickErrorLine } from './loader'
import { latestNeoForgeByMc, neoforgeVersions, parseNeoForgeVersion } from './neoforge'

const releases: GameVersion[] = [
  '26.3',
  '26.2',
  '26.1.2',
  '1.21.1',
  '1.21',
  '1.20.1',
  '1.16.5'
].map((id) => ({ id, releaseTime: '' }))

describe('Fabric', () => {
  it('安定版の Minecraft だけを、Mojang の並びで返す', () => {
    const games = [
      { version: '26.4-rc-1', stable: false },
      { version: '26.3', stable: true },
      { version: '1.21.1', stable: true },
      { version: '1.16.5', stable: true },
      { version: '1.8.9', stable: true }
    ]
    const loaders = [
      { version: '0.20.1', stable: true },
      { version: '0.20.0', stable: false }
    ]
    expect(fabricVersions(releases, games, loaders)).toEqual([
      { id: '26.3', releaseTime: '', loaderVersion: '0.20.1' },
      { id: '1.21.1', releaseTime: '', loaderVersion: '0.20.1' },
      { id: '1.16.5', releaseTime: '', loaderVersion: '0.20.1' }
    ])
  })

  it('安定版のローダーがなければ何も返さない', () => {
    expect(fabricVersions(releases, [{ version: '26.3', stable: true }], [])).toEqual([])
  })

  it('一番新しい安定版を選ぶ', () => {
    expect(
      latestStable([
        { version: '1.1.3', stable: false },
        { version: '1.1.2', stable: true },
        { version: '1.1.1', stable: true }
      ])?.version
    ).toBe('1.1.2')
  })
})

describe('Forge', () => {
  const promos = {
    '26.3-latest': '66.1.9',
    '26.3-recommended': '66.1.8',
    '1.20.1-latest': '47.4.29',
    '1.20.1-recommended': '47.4.28',
    '26.1.2-latest': '64.1.6',
    '1.16.5-latest': '36.2.42'
  }

  it('おすすめ版を優先し、なければ最新版を使う', () => {
    expect(forgeVersionFor(promos, '26.3')).toBe('66.1.8')
    expect(forgeVersionFor(promos, '26.1.2')).toBe('64.1.6')
    expect(forgeVersionFor(promos, '1.21')).toBeUndefined()
  })

  it('Forge があるバージョンだけを返す', () => {
    expect(forgeVersions(releases, promos).map((v) => `${v.id}:${v.loaderVersion}`)).toEqual([
      '26.3:66.1.8',
      '26.1.2:64.1.6',
      '1.20.1:47.4.28',
      '1.16.5:36.2.42'
    ])
  })

  describe('起動方法を探す', () => {
    const temps: string[] = []
    afterEach(() => {
      for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true })
    })
    const makeDir = (files: string[]): string => {
      const dir = mkdtempSync(join(tmpdir(), 'sabakan-forge-'))
      temps.push(dir)
      for (const f of files) {
        mkdirSync(join(dir, f, '..'), { recursive: true })
        writeFileSync(join(dir, f), '')
      }
      return dir
    }

    it('1.17 以降は win_args.txt を使う', () => {
      const path = 'libraries/net/minecraftforge/forge/1.20.1-47.4.28/win_args.txt'
      expect(findForgeLaunchTarget(makeDir([path]), '1.20.1-47.4.28')).toEqual({
        kind: 'argfile',
        path
      })
    })

    it('shim の jar があればそれを使う', () => {
      const dir = makeDir(['forge-26.3-66.1.8-shim.jar'])
      expect(findForgeLaunchTarget(dir, '26.3-66.1.8')).toEqual({
        kind: 'jar',
        path: 'forge-26.3-66.1.8-shim.jar'
      })
    })

    it('1.16.5 は forge-….jar を使う', () => {
      const dir = makeDir(['forge-1.16.5-36.2.42.jar', 'minecraft_server.1.16.5.jar'])
      expect(findForgeLaunchTarget(dir, '1.16.5-36.2.42')).toEqual({
        kind: 'jar',
        path: 'forge-1.16.5-36.2.42.jar'
      })
    })

    it('見つからなければ null', () => {
      expect(findForgeLaunchTarget(makeDir([]), '1.16.5-36.2.42')).toBeNull()
    })
  })
})

describe('NeoForge', () => {
  it('バージョンから Minecraft のバージョンを読み取る', () => {
    expect(parseNeoForgeVersion('21.1.77')).toMatchObject({ mcVersion: '1.21.1', beta: false })
    expect(parseNeoForgeVersion('21.0.167')).toMatchObject({ mcVersion: '1.21' })
    expect(parseNeoForgeVersion('20.2.3-beta')).toMatchObject({ mcVersion: '1.20.2', beta: true })
    expect(parseNeoForgeVersion('26.3.0.119')).toMatchObject({ mcVersion: '26.3', beta: false })
    expect(parseNeoForgeVersion('26.1.2.130')).toMatchObject({ mcVersion: '26.1.2' })
    expect(parseNeoForgeVersion('26.1.1.0-beta')).toMatchObject({ mcVersion: '26.1.1', beta: true })
  })

  it('アルファ版・スナップショット・エイプリルフール版は使わない', () => {
    expect(parseNeoForgeVersion('26.1.0.0-alpha.1+snapshot-1')).toBeNull()
    expect(parseNeoForgeVersion('0.25w14craftmine.3-beta')).toBeNull()
  })

  it('安定版の最新を選び、安定版がなければベータ版の最新を選ぶ', () => {
    const best = latestNeoForgeByMc([
      '21.1.9',
      '21.1.10',
      '21.1.100-beta',
      '21.2.0-beta',
      '21.2.1-beta',
      '26.3.0.9',
      '26.3.0.10'
    ])
    expect(best.get('1.21.1')?.version).toBe('21.1.10')
    expect(best.get('1.21.2')?.version).toBe('21.2.1-beta')
    expect(best.get('26.3')?.version).toBe('26.3.0.10')
  })

  it('NeoForge があるバージョンだけを返す', () => {
    const list = neoforgeVersions(releases, ['21.1.268', '21.0.167', '26.3.0.119', '26.2.0.5-beta'])
    expect(list.map((v) => `${v.id}:${v.loaderVersion}:${v.loaderBeta}`)).toEqual([
      '26.3:26.3.0.119:false',
      '26.2:26.2.0.5-beta:true',
      '1.21.1:21.1.268:false',
      '1.21:21.0.167:false'
    ])
  })
})

describe('共通の部品', () => {
  it('URL に入れられないバージョン文字列は受け付けない', () => {
    expect(assertSafeVersion('47.4.28')).toBe('47.4.28')
    expect(() => assertSafeVersion('../evil')).toThrow()
    expect(() => assertSafeVersion('1.0/../../x')).toThrow()
  })

  it('インストーラーの出力から、エラーらしい行を選ぶ', () => {
    expect(
      pickErrorLine(['Downloading library', 'There was an error during installation', 'Bye'])
    ).toBe('There was an error during installation')
    expect(pickErrorLine(['a', 'b'])).toBe('b')
    expect(pickErrorLine([])).toBeUndefined()
  })
})

import { existsSync } from 'fs'
import { join } from 'path'
import type { GameVersion } from '../../../shared/servers'
import { SabakanError } from '../errors'
import { fetchJsonCached } from '../http'
import { cacheDir } from '../paths'
import {
  assertSafeVersion,
  cached,
  fetchSha256,
  type LoaderPlan,
  type LoaderProvider
} from './loader'
import type { VanillaProvider } from './vanilla'

const VERSIONS = 'https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge'
const MAVEN = 'https://maven.neoforged.net/releases/net/neoforged/neoforge'

export interface NeoForgeVersion {
  version: string
  mcVersion: string
  beta: boolean
  /** 並べ替え用の数字 */
  numbers: number[]
}

/**
 * NeoForge のバージョンから、対応する Minecraft のバージョンを読み取る。
 * - 〜1.21.x：21.1.77 → 1.21.1、21.0.167 → 1.21（「1.」を省いた形）
 * - 26.1 以降：26.1.2.130 → 26.1.2、26.3.0.119 → 26.3（最後の数字がビルド番号）
 * アルファ版・スナップショット・エイプリルフール版は対象外。
 */
export function parseNeoForgeVersion(version: string): NeoForgeVersion | null {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-(beta))?$/.exec(version)
  if (!m) return null
  const [, a, b, c, d, beta] = m
  const major = Number(a)
  let mcVersion: string
  if (d !== undefined) {
    if (major < 26) return null
    mcVersion = c === '0' ? `${a}.${b}` : `${a}.${b}.${c}`
  } else {
    if (major >= 26 || major < 20) return null
    mcVersion = b === '0' ? `1.${a}` : `1.${a}.${b}`
  }
  const numbers = [a, b, c, d ?? '0'].map(Number)
  return { version, mcVersion, beta: beta !== undefined, numbers }
}

function compare(a: NeoForgeVersion, b: NeoForgeVersion): number {
  for (let i = 0; i < a.numbers.length; i++) {
    if (a.numbers[i] !== b.numbers[i]) return a.numbers[i] - b.numbers[i]
  }
  return Number(b.beta) - Number(a.beta)
}

/** Minecraft バージョンごとに、安定版の最新（なければベータ版の最新）を選ぶ */
export function latestNeoForgeByMc(versions: string[]): Map<string, NeoForgeVersion> {
  const best = new Map<string, NeoForgeVersion>()
  for (const raw of versions) {
    const v = parseNeoForgeVersion(raw)
    if (!v) continue
    const current = best.get(v.mcVersion)
    const better =
      !current || (current.beta && !v.beta) || (current.beta === v.beta && compare(v, current) > 0)
    if (better) best.set(v.mcVersion, v)
  }
  return best
}

export function neoforgeVersions(releases: GameVersion[], versions: string[]): GameVersion[] {
  const best = latestNeoForgeByMc(versions)
  return releases.flatMap((r) => {
    const v = best.get(r.id)
    return v ? [{ ...r, loaderVersion: v.version, loaderBeta: v.beta }] : []
  })
}

export class NeoForgeProvider implements LoaderProvider {
  constructor(private readonly vanilla: VanillaProvider) {}

  private readonly versions = cached(() =>
    fetchJsonCached<{ versions: string[] }>(VERSIONS, join(cacheDir(), 'neoforge-versions.json'))
  )

  async listVersions(): Promise<GameVersion[]> {
    const [releases, { versions }] = await Promise.all([
      this.vanilla.listVersions(),
      this.versions()
    ])
    return neoforgeVersions(releases, versions)
  }

  async plan(mcVersion: string, wanted?: string): Promise<LoaderPlan> {
    const version = (await this.listVersions()).find((v) => v.id === mcVersion)
    if (!version?.loaderVersion) {
      throw new SabakanError('invalidInput', `neoforge does not support ${mcVersion}`)
    }
    const loaderVersion = assertSafeVersion(wanted ?? version.loaderVersion)
    if (wanted && parseNeoForgeVersion(wanted)?.mcVersion !== mcVersion) {
      throw new SabakanError('invalidInput', `neoforge ${wanted} is not for ${mcVersion}`)
    }
    const url = `${MAVEN}/${loaderVersion}/neoforge-${loaderVersion}-installer.jar`
    const argfile = `libraries/net/neoforged/neoforge/${loaderVersion}/win_args.txt`
    return {
      loaderVersion,
      installer: { url, sha256: await fetchSha256(url), fileName: 'neoforge-installer.jar' },
      needsVanillaServerJar: false,
      installArgs: ['--installServer', '.'],
      findLaunchTarget: (dir) =>
        existsSync(join(dir, argfile)) ? { kind: 'argfile', path: argfile } : null,
      useVanillaLog4jConfig: false
    }
  }
}

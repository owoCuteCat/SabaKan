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

const META = 'https://meta.fabricmc.net/v2/versions'
const MAVEN = 'https://maven.fabricmc.net/net/fabricmc/fabric-installer'
/** Fabric のインストーラーが作る起動用の jar */
export const FABRIC_LAUNCHER = 'fabric-server-launch.jar'

interface Versioned {
  version: string
  stable: boolean
}

/** 安定版のうち一番新しいもの（API は新しい順に並んでいる） */
export function latestStable<T extends Versioned>(list: T[]): T | undefined {
  return list.find((v) => v.stable)
}

/** Mojang の正式版のうち、Fabric が安定版として対応しているもの */
export function fabricVersions(
  releases: GameVersion[],
  games: Versioned[],
  loaders: Versioned[]
): GameVersion[] {
  const loader = latestStable(loaders)
  if (!loader) return []
  const stableGames = new Set(games.filter((g) => g.stable).map((g) => g.version))
  return releases
    .filter((r) => stableGames.has(r.id))
    .map((r) => ({ ...r, loaderVersion: loader.version }))
}

export class FabricProvider implements LoaderProvider {
  constructor(private readonly vanilla: VanillaProvider) {}

  private readonly meta = cached(async () => {
    const get = <T>(path: string): Promise<T> =>
      fetchJsonCached<T>(`${META}/${path}`, join(cacheDir(), `fabric-${path}.json`))
    const [games, loaders, installers] = await Promise.all([
      get<Versioned[]>('game'),
      get<Versioned[]>('loader'),
      get<Versioned[]>('installer')
    ])
    return { games, loaders, installers }
  })

  async listVersions(): Promise<GameVersion[]> {
    const [releases, { games, loaders }] = await Promise.all([
      this.vanilla.listVersions(),
      this.meta()
    ])
    return fabricVersions(releases, games, loaders)
  }

  async plan(mcVersion: string, wanted?: string): Promise<LoaderPlan> {
    const version = (await this.listVersions()).find((v) => v.id === mcVersion)
    if (!version?.loaderVersion) {
      throw new SabakanError('invalidInput', `fabric does not support ${mcVersion}`)
    }
    const installer = latestStable((await this.meta()).installers)
    if (!installer) throw new SabakanError('notFound', 'fabric installer')
    const iv = assertSafeVersion(installer.version)
    const loaderVersion = assertSafeVersion(wanted ?? version.loaderVersion)
    const url = `${MAVEN}/${iv}/fabric-installer-${iv}.jar`
    return {
      loaderVersion,
      installer: { url, sha256: await fetchSha256(url), fileName: 'fabric-installer.jar' },
      // Minecraft 本体は SabaKan が Mojang から取ってきて、ハッシュで確かめてから置く
      needsVanillaServerJar: true,
      installArgs: ['server', '-dir', '.', '-mcversion', mcVersion, '-loader', loaderVersion],
      findLaunchTarget: (dir) =>
        existsSync(join(dir, FABRIC_LAUNCHER)) ? { kind: 'jar', path: FABRIC_LAUNCHER } : null,
      useVanillaLog4jConfig: true
    }
  }
}

import { existsSync } from 'fs'
import { join } from 'path'
import type { GameVersion, LaunchTarget } from '../../../shared/servers'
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

const PROMOTIONS = 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
const MAVEN = 'https://maven.minecraftforge.net/net/minecraftforge/forge'

interface Promotions {
  promos: Record<string, string>
}

/** おすすめ版（recommended）があればそれ、なければ最新版（latest） */
export function forgeVersionFor(
  promos: Record<string, string>,
  mcVersion: string
): string | undefined {
  return promos[`${mcVersion}-recommended`] ?? promos[`${mcVersion}-latest`]
}

export function forgeVersions(
  releases: GameVersion[],
  promos: Record<string, string>
): GameVersion[] {
  return releases.flatMap((r) => {
    const loaderVersion = forgeVersionFor(promos, r.id)
    return loaderVersion ? [{ ...r, loaderVersion }] : []
  })
}

/**
 * インストール後の起動方法を探す。
 * - 1.17 以降：libraries/…/win_args.txt を java @ファイル で渡す
 * - 1.20.3 以降の一部：forge-…-shim.jar
 * - 1.16.5：forge-….jar
 */
export function findForgeLaunchTarget(dir: string, full: string): LaunchTarget | null {
  const argfile = `libraries/net/minecraftforge/forge/${full}/win_args.txt`
  if (existsSync(join(dir, argfile))) return { kind: 'argfile', path: argfile }
  for (const jar of [
    `forge-${full}-shim.jar`,
    `forge-${full}.jar`,
    `forge-${full}-universal.jar`
  ]) {
    if (existsSync(join(dir, jar))) return { kind: 'jar', path: jar }
  }
  return null
}

export class ForgeProvider implements LoaderProvider {
  constructor(private readonly vanilla: VanillaProvider) {}

  private readonly promotions = cached(() =>
    fetchJsonCached<Promotions>(PROMOTIONS, join(cacheDir(), 'forge-promotions.json'))
  )

  async listVersions(): Promise<GameVersion[]> {
    const [releases, { promos }] = await Promise.all([
      this.vanilla.listVersions(),
      this.promotions()
    ])
    return forgeVersions(releases, promos)
  }

  async plan(mcVersion: string, wanted?: string): Promise<LoaderPlan> {
    const version = (await this.listVersions()).find((v) => v.id === mcVersion)
    if (!version?.loaderVersion) {
      throw new SabakanError('invalidInput', `forge does not support ${mcVersion}`)
    }
    const loaderVersion = assertSafeVersion(wanted ?? version.loaderVersion)
    const full = `${assertSafeVersion(mcVersion)}-${loaderVersion}`
    const url = `${MAVEN}/${full}/forge-${full}-installer.jar`
    return {
      loaderVersion,
      installer: { url, sha256: await fetchSha256(url), fileName: 'forge-installer.jar' },
      needsVanillaServerJar: false,
      installArgs: ['--installServer', '.'],
      findLaunchTarget: (dir) => findForgeLaunchTarget(dir, full),
      useVanillaLog4jConfig: false
    }
  }
}

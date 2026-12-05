import { join } from 'path'
import type { GameVersion } from '../../../shared/servers'
import { SabakanError } from '../errors'
import { fetchJsonCached, fetchText, sha1Hex } from '../http'
import { cacheDir } from '../paths'

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'

/** 対応する一番古いバージョン */
export const OLDEST_SUPPORTED_VERSION = '1.16.5'

export interface ManifestEntry {
  id: string
  type: string
  url: string
  releaseTime: string
  sha1: string
}

export interface Manifest {
  latest: { release: string; snapshot: string }
  versions: ManifestEntry[]
}

interface VersionJson {
  downloads?: { server?: { url: string; sha1: string; size: number } }
  javaVersion?: { majorVersion: number }
}

export interface ResolvedVanilla {
  server: { url: string; sha1: string; size: number }
  /** Mojang が指定する Java（古いバージョンでは未指定） */
  javaMajor?: number
}

/** 正式版のうち、対応範囲（1.16.5 以降）のものを新しい順で返す */
export function supportedReleases(manifest: Manifest): ManifestEntry[] {
  const releases = manifest.versions.filter((v) => v.type === 'release')
  const oldest = releases.findIndex((v) => v.id === OLDEST_SUPPORTED_VERSION)
  return oldest === -1 ? releases : releases.slice(0, oldest + 1)
}

/**
 * Log4Shell（2021年の重大な脆弱性）対策。Mojang の案内どおりに起動オプションを足す。
 * 1.18.1 以降は修正済み。
 */
export const LOG4J_CONFIG_112_116 = {
  fileName: 'log4j2_112-116.xml',
  url: 'https://launcher.mojang.com/v1/objects/02937d122c86ce73319ef9975b58896fc1b491d1/log4j2_112-116.xml',
  sha1: '02937d122c86ce73319ef9975b58896fc1b491d1'
}

export function log4jMitigation(versionId: string): {
  jvmArgs: string[]
  configFile?: typeof LOG4J_CONFIG_112_116
} {
  if (['1.17', '1.17.1', '1.18'].includes(versionId)) {
    return { jvmArgs: ['-Dlog4j2.formatMsgNoLookups=true'] }
  }
  if (/^1\.1[2-6](\.\d+)?$/.test(versionId)) {
    return {
      jvmArgs: [`-Dlog4j.configurationFile=${LOG4J_CONFIG_112_116.fileName}`],
      configFile: LOG4J_CONFIG_112_116
    }
  }
  return { jvmArgs: [] }
}

export class VanillaProvider {
  private manifest?: Promise<Manifest>

  private loadManifest(): Promise<Manifest> {
    if (!this.manifest) {
      this.manifest = fetchJsonCached<Manifest>(
        MANIFEST_URL,
        join(cacheDir(), 'vanilla-manifest.json')
      ).catch((error) => {
        // 失敗したら、次に呼ばれたときにもう一度取りに行く
        this.manifest = undefined
        throw error
      })
    }
    return this.manifest
  }

  async listVersions(): Promise<GameVersion[]> {
    const manifest = await this.loadManifest()
    return supportedReleases(manifest).map(({ id, releaseTime }) => ({ id, releaseTime }))
  }

  async resolve(versionId: string): Promise<ResolvedVanilla> {
    const manifest = await this.loadManifest()
    const entry = supportedReleases(manifest).find((v) => v.id === versionId)
    if (!entry) throw new SabakanError('invalidInput', `unsupported version: ${versionId}`)

    // バージョン情報そのものも、一覧に書かれたハッシュで確かめる
    const text = await fetchText(entry.url)
    if (sha1Hex(text) !== entry.sha1) {
      throw new SabakanError('checksum', `version json for ${versionId}`)
    }
    const json = JSON.parse(text) as VersionJson
    const server = json.downloads?.server
    if (!server) throw new SabakanError('notFound', `no server download for ${versionId}`)
    return { server, javaMajor: json.javaVersion?.majorVersion }
  }
}

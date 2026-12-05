/**
 * Modrinth API（https://docs.modrinth.com/api/）。API キーは不要。
 * User-Agent は http.ts で「SabaKan/<バージョン>」を付けている。
 */
import type { LoaderType } from '../../../shared/servers'
import { SabakanError } from '../errors'
import { fetchJson, httpGet, postJson } from '../http'

const API = 'https://api.modrinth.com/v2'

export interface MrFile {
  url: string
  filename: string
  primary: boolean
  size: number
  hashes: { sha1?: string; sha512?: string }
}

export interface MrDependency {
  version_id: string | null
  project_id: string | null
  file_name?: string | null
  dependency_type: 'required' | 'optional' | 'incompatible' | 'embedded'
}

export interface MrVersion {
  id: string
  project_id: string
  name?: string
  version_number: string
  version_type: 'release' | 'beta' | 'alpha'
  game_versions: string[]
  loaders: string[]
  files: MrFile[]
  dependencies: MrDependency[]
  date_published: string
}

export type MrSide = 'required' | 'optional' | 'unsupported' | 'unknown'

export interface MrProject {
  id: string
  slug: string
  title: string
  description: string
  icon_url?: string | null
  client_side: MrSide
  server_side: MrSide
  project_type: string
}

export interface MrSearchHit {
  project_id: string
  slug: string
  title: string
  description: string
  author: string
  icon_url?: string | null
  downloads: number
  client_side: MrSide
  server_side: MrSide
}

/** Modrinth の ID・スラッグとして安全な形か（URL に入れる前に確かめる） */
export function isSafeModrinthId(id: string): boolean {
  return /^[A-Za-z0-9_.-]{1,64}$/.test(id)
}

function assertId(id: string): string {
  if (!isSafeModrinthId(id)) throw new SabakanError('invalidInput', `modrinth id ${id}`)
  return id
}

const q = (value: unknown): string => encodeURIComponent(JSON.stringify(value))

/** そのサーバーで使える Modrinth の loaders（NeoForge 1.20.1 は Forge の Mod も動く） */
export function loadersFor(type: LoaderType, mcVersion: string): string[] {
  if (type === 'neoforge' && mcVersion === '1.20.1') return ['neoforge', 'forge']
  return [type]
}

/** サーバーには入れられない（クライアント専用） */
export function isClientOnly(p: { server_side: MrSide }): boolean {
  return p.server_side === 'unsupported'
}

export async function searchMods(options: {
  query: string
  type: LoaderType
  mcVersion: string
  offset: number
  limit: number
}): Promise<{ hits: MrSearchHit[]; total: number }> {
  const loaders = loadersFor(options.type, options.mcVersion)
  const facets: string[][] = [
    loaders.map((l) => `categories:${l}`),
    [`versions:${options.mcVersion}`],
    ['project_type:mod']
  ]
  const query = options.query.trim().slice(0, 100)
  // 何も入力していないときは、サーバーに入れられるものだけを人気順で出す
  if (!query) facets.push(['server_side!=unsupported'])
  const url =
    `${API}/search?facets=${q(facets)}&limit=${options.limit}&offset=${options.offset}` +
    `&index=${query ? 'relevance' : 'downloads'}` +
    (query ? `&query=${encodeURIComponent(query)}` : '')
  const res = await fetchJson<{ hits: MrSearchHit[]; total_hits: number }>(url)
  return { hits: res.hits, total: res.total_hits }
}

/** プロジェクト（ID かスラッグ）。見つからなければ null */
export async function getProject(idOrSlug: string): Promise<MrProject | null> {
  const res = await httpGet(`${API}/project/${assertId(idOrSlug)}`)
  if (res.status === 404) return null
  if (!res.ok) throw new SabakanError('network', `HTTP ${res.status} modrinth project`)
  return (await res.json()) as MrProject
}

export async function getProjects(ids: string[]): Promise<MrProject[]> {
  if (ids.length === 0) return []
  ids.forEach(assertId)
  const result: MrProject[] = []
  for (let i = 0; i < ids.length; i += 100) {
    result.push(
      ...(await fetchJson<MrProject[]>(`${API}/projects?ids=${q(ids.slice(i, i + 100))}`))
    )
  }
  return result
}

export function getVersion(id: string): Promise<MrVersion> {
  return fetchJson<MrVersion>(`${API}/version/${assertId(id)}`)
}

export function listProjectVersions(
  projectId: string,
  loaders: string[],
  mcVersion: string
): Promise<MrVersion[]> {
  return fetchJson<MrVersion[]>(
    `${API}/project/${assertId(projectId)}/version?loaders=${q(loaders)}&game_versions=${q([mcVersion])}`
  )
}

/** いちばんよいバージョン：正式版の最新 → なければベータ版 → アルファ版 */
export function pickVersion(versions: MrVersion[]): MrVersion | undefined {
  const newest = (type: MrVersion['version_type']): MrVersion | undefined =>
    versions
      .filter((v) => v.version_type === type)
      .sort((a, b) => b.date_published.localeCompare(a.date_published))[0]
  return newest('release') ?? newest('beta') ?? newest('alpha')
}

const STABILITY: Record<MrVersion['version_type'], number> = { release: 2, beta: 1, alpha: 0 }

/**
 * 更新先を決める。今より不安定な版（リリース版 → ベータ版など）には更新しない。
 * newest は Modrinth が返した最新版（種類を区別しない）、candidates はそのプロジェクトの版の一覧
 */
export function pickUpdate(
  current: MrVersion,
  newest: MrVersion,
  candidates: MrVersion[] = []
): MrVersion | undefined {
  const minimum = STABILITY[current.version_type]
  const target =
    STABILITY[newest.version_type] >= minimum
      ? newest
      : candidates
          .filter((v) => STABILITY[v.version_type] >= minimum)
          .sort((a, b) => b.date_published.localeCompare(a.date_published))[0]
  return target && target.id !== current.id && target.date_published > current.date_published
    ? target
    : undefined
}

/** 今より不安定な版しか見つからなかった（一覧を取り寄せて選び直す必要がある） */
export function isLessStable(newest: MrVersion, current: MrVersion): boolean {
  return STABILITY[newest.version_type] < STABILITY[current.version_type]
}

export function primaryFile(version: MrVersion): MrFile | undefined {
  return version.files.find((f) => f.primary) ?? version.files[0]
}

/** jar の SHA-1 から、Modrinth のバージョンを調べる */
export async function versionsByHash(sha1s: string[]): Promise<Record<string, MrVersion>> {
  if (sha1s.length === 0) return {}
  return postJson<Record<string, MrVersion>>(`${API}/version_files`, {
    hashes: sha1s,
    algorithm: 'sha1'
  })
}

/** jar の SHA-1 ごとに、このサーバーで使える最新のバージョンを調べる */
export async function latestByHash(
  sha1s: string[],
  loaders: string[],
  mcVersion: string
): Promise<Record<string, MrVersion>> {
  if (sha1s.length === 0) return {}
  return postJson<Record<string, MrVersion>>(`${API}/version_files/update`, {
    hashes: sha1s,
    algorithm: 'sha1',
    loaders,
    game_versions: [mcVersion]
  })
}

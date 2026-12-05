/**
 * サーバーの mods フォルダの管理（一覧・検索・追加・更新・有効/無効・削除）
 */
import { createHash } from 'crypto'
import { createReadStream } from 'fs'
import { copyFile, link, mkdir, mkdtemp, readdir, rename, rm, stat, writeFile } from 'fs/promises'
import { basename, extname, join } from 'path'
import {
  canonicalModId,
  loaderMatches,
  MOD_SEARCH_PAGE,
  type InstalledMod,
  type MissingDependency,
  type ModAddResult,
  type ModInstallResult,
  type ModIssue,
  type ModList,
  type ModSearchResult,
  type ModUpdateResult
} from '../../../shared/mods'
import type { LoaderType } from '../../../shared/servers'
import { createZip } from '../archive'
import { SabakanError } from '../errors'
import { downloadFile } from '../http'
import { readJarInfo, type JarInfo } from './mod-meta'
import {
  getProject,
  getProjects,
  getVersion,
  isClientOnly,
  isLessStable,
  isSafeModrinthId,
  latestByHash,
  listProjectVersions,
  loadersFor,
  pickUpdate,
  pickVersion,
  primaryFile,
  searchMods,
  versionsByHash,
  type MrProject,
  type MrVersion
} from './modrinth'

export interface ModServer {
  dir: string
  type: LoaderType
  mcVersion: string
  /** クライアント専用でも、本人が「使う」と決めた Mod の SHA-1 */
  keep?: string[]
}

/** ローダーやゲーム本体が最初から持っている Mod ID（前提 Mod のチェックで「ある」とみなす） */
const BUILTIN_MOD_IDS = new Set([
  'minecraft',
  'java',
  'fabricloader',
  'fabric-loader',
  'quilt_loader',
  'forge',
  'neoforge',
  'javafml',
  'lowcodefml',
  'mixinextras'
])

const EMPTY_JAR: JarInfo = { loaders: [], clientOnly: false, provides: [], depends: [] }

interface LocalMod {
  file: string
  enabled: boolean
  size: number
  sha1: string
  jar: JarInfo
}

export const DISABLED_SUFFIX = '.disabled'
/** 手で追加できる jar の大きさの上限 */
const MAX_JAR_BYTES = 512 * 1024 * 1024
/** 前提 Mod をたどる数の上限（おかしなデータで終わらなくならないように） */
const MAX_RESOLVE = 60

/** mods フォルダの中のファイル名として安全か */
export function isModFileName(file: string): boolean {
  return (
    // eslint-disable-next-line no-control-regex
    /^[^\\/:*?"<>|\x00-\x1f]{1,200}$/.test(file) &&
    file !== '.' &&
    file !== '..' &&
    /\.jar(\.disabled)?$/i.test(file)
  )
}

/** Modrinth のファイル名を、mods フォルダに置ける名前にする */
export function safeJarName(name: string): string {
  const cleaned = basename(name.replace(/\\/g, '/'))
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .slice(0, 180)
  return extname(cleaned).toLowerCase() === '.jar' ? cleaned : `${cleaned}.jar`
}

function sha1OfFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha1')
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}

export class ModManager {
  /** ファイルごとの解析結果（大きさと更新日時が同じなら読み直さない） */
  private readonly local = new Map<string, { key: string; mod: LocalMod }>()
  /** SHA-1 → Modrinth のバージョン（見つからなかったものは null） */
  private readonly byHash = new Map<string, MrVersion | null>()
  private readonly projects = new Map<string, MrProject>()

  modsDir(dir: string): string {
    return join(dir, 'mods')
  }

  /** mods フォルダの jar を読む（Modrinth には問い合わせない） */
  async scan(dir: string): Promise<LocalMod[]> {
    const folder = this.modsDir(dir)
    let names: string[]
    try {
      names = await readdir(folder)
    } catch {
      return []
    }
    const mods: LocalMod[] = []
    for (const file of names) {
      if (!isModFileName(file)) continue
      const path = join(folder, file)
      try {
        const s = await stat(path)
        if (!s.isFile()) continue
        const key = `${s.size}:${s.mtimeMs}`
        const cached = this.local.get(path)
        if (cached?.key === key) {
          mods.push(cached.mod)
          continue
        }
        const jar = await readJarInfo(path).catch(() => EMPTY_JAR)
        const mod: LocalMod = {
          file,
          enabled: !file.toLowerCase().endsWith(DISABLED_SUFFIX),
          size: s.size,
          sha1: await sha1OfFile(path),
          jar
        }
        this.local.set(path, { key, mod })
        mods.push(mod)
      } catch {
        // 消された直後など
      }
    }
    return mods.sort((a, b) =>
      (a.jar.name ?? a.file).localeCompare(b.jar.name ?? b.file, undefined, {
        sensitivity: 'base'
      })
    )
  }

  /** jar の SHA-1 から Modrinth の情報を集める（オフラインなら false） */
  private async identify(mods: LocalMod[]): Promise<boolean> {
    try {
      const unknown = mods.map((m) => m.sha1).filter((h) => !this.byHash.has(h))
      if (unknown.length > 0) {
        const found = await versionsByHash(unknown)
        for (const h of unknown) this.byHash.set(h, found[h] ?? null)
      }
      const ids = [
        ...new Set(mods.map((m) => this.byHash.get(m.sha1)?.project_id).filter(Boolean))
      ].filter((id): id is string => !!id && !this.projects.has(id))
      for (const p of await getProjects(ids)) this.projects.set(p.id, p)
      return true
    } catch {
      return false
    }
  }

  async list(server: ModServer): Promise<ModList> {
    const mods = await this.scan(server.dir)
    const online = await this.identify(mods)
    const updates: Record<string, MrVersion | undefined> = {}
    if (online) {
      const loaders = loadersFor(server.type, server.mcVersion)
      const hashes = mods.filter((m) => m.enabled && this.byHash.get(m.sha1)).map((m) => m.sha1)
      const latest = await latestByHash(hashes, loaders, server.mcVersion).catch(
        () => ({}) as Record<string, MrVersion>
      )
      for (const [hash, newest] of Object.entries(latest)) {
        const current = this.byHash.get(hash)
        if (!current) continue
        // 最新がベータ版などのときは、一覧から今と同じくらい安定した版を選び直す
        const candidates = isLessStable(newest, current)
          ? await listProjectVersions(current.project_id, loaders, server.mcVersion).catch(() => [])
          : []
        updates[hash] = pickUpdate(current, newest, candidates)
      }
    }
    return { mods: mods.map((m) => this.describe(server, m, updates[m.sha1])), online }
  }

  /** クライアント専用か（jar の印・よく知られた Mod・Modrinth の情報） */
  private isClientOnlyMod(mod: LocalMod): boolean {
    if (mod.jar.clientOnly) return true
    const version = this.byHash.get(mod.sha1)
    const project = version ? this.projects.get(version.project_id) : undefined
    return !!project && isClientOnly(project)
  }

  private describe(server: ModServer, mod: LocalMod, newest?: MrVersion): InstalledMod {
    const version = this.byHash.get(mod.sha1) ?? undefined
    const project = version ? this.projects.get(version.project_id) : undefined
    const issues: ModIssue[] = []
    const clientOnly = this.isClientOnlyMod(mod)
    if (clientOnly) issues.push('clientOnly')
    if (!loaderMatches(server.type, server.mcVersion, mod.jar.loaders)) issues.push('wrongLoader')
    if (version && !version.game_versions.includes(server.mcVersion)) issues.push('wrongVersion')
    const hasUpdate = newest && version && primaryFile(newest)
    return {
      file: mod.file,
      enabled: mod.enabled,
      size: mod.size,
      sha1: mod.sha1,
      modId: mod.jar.modId,
      name: project?.title ?? mod.jar.name ?? mod.jar.modId,
      version: mod.jar.version ?? version?.version_number,
      loaders: mod.jar.loaders,
      modrinth: version
        ? {
            projectId: version.project_id,
            versionId: version.id,
            slug: project?.slug,
            title: project?.title,
            iconUrl: project?.icon_url ?? undefined
          }
        : undefined,
      issues,
      kept: clientOnly && (server.keep ?? []).includes(mod.sha1) ? true : undefined,
      depends: mod.jar.depends.map(canonicalModId),
      update: hasUpdate ? { versionId: newest.id, versionNumber: newest.version_number } : undefined
    }
  }

  /** 入っている Mod の Modrinth プロジェクト ID */
  private async installedProjects(server: ModServer): Promise<Map<string, LocalMod>> {
    const mods = await this.scan(server.dir)
    await this.identify(mods)
    const installed = new Map<string, LocalMod>()
    for (const mod of mods) {
      const projectId = this.byHash.get(mod.sha1)?.project_id
      // 同じ Mod が2つあるときは、有効なほうを優先する
      if (projectId && !installed.get(projectId)?.enabled) installed.set(projectId, mod)
    }
    return installed
  }

  async search(server: ModServer, query: string, offset: number): Promise<ModSearchResult> {
    const [{ hits, total }, installed] = await Promise.all([
      searchMods({
        query,
        type: server.type,
        mcVersion: server.mcVersion,
        offset: Math.max(0, Math.floor(offset) || 0),
        limit: MOD_SEARCH_PAGE
      }),
      this.installedProjects(server)
    ])
    return {
      total,
      offset,
      hits: hits.map((h) => ({
        projectId: h.project_id,
        slug: h.slug,
        title: h.title,
        description: h.description,
        author: h.author,
        iconUrl: h.icon_url ?? undefined,
        downloads: h.downloads,
        clientOnly: isClientOnly(h),
        installed: installed.has(h.project_id)
      }))
    }
  }

  /**
   * Mod を入れる。必要な前提 Mod（required）も一緒に入れる。
   * 先にすべて調べてから、まとめてダウンロードする（途中で合わないものがあれば何も入れない）。
   */
  async install(server: ModServer, projectIdOrSlug: string): Promise<ModInstallResult> {
    if (!isSafeModrinthId(projectIdOrSlug)) throw new SabakanError('invalidInput', 'project')
    const loaders = loadersFor(server.type, server.mcVersion)
    const installed = await this.installedProjects(server)
    const result: ModInstallResult = { installed: [], skippedClientOnly: [] }
    const plan: { title: string; version: MrVersion }[] = []
    /** 入っているが無効になっている Mod（有効に戻す） */
    const toEnable: { title: string; file: string }[] = []
    const queue: { projectId?: string; versionId?: string; root: boolean }[] = [
      { projectId: projectIdOrSlug, root: true }
    ]
    const seen = new Set<string>()

    for (let i = 0; queue.length > 0 && i < MAX_RESOLVE; i++) {
      const item = queue.shift()!
      let version: MrVersion | undefined
      let projectId = item.projectId
      if (item.versionId && isSafeModrinthId(item.versionId)) {
        version = await getVersion(item.versionId)
        projectId = version.project_id
      }
      if (!projectId) continue
      const project = await getProject(projectId)
      if (!project) {
        if (item.root) throw new SabakanError('notFound', projectIdOrSlug)
        continue
      }
      if (seen.has(project.id)) continue
      seen.add(project.id)
      const existing = installed.get(project.id)
      if (existing) {
        if (!existing.enabled) toEnable.push({ title: project.title, file: existing.file })
        continue
      }
      if (isClientOnly(project)) {
        if (item.root) throw new SabakanError('clientOnlyMod', project.title)
        result.skippedClientOnly.push(project.title)
        continue
      }
      const fits = (v: MrVersion): boolean =>
        v.game_versions.includes(server.mcVersion) && v.loaders.some((l) => loaders.includes(l))
      if (!version || !fits(version)) {
        version = pickVersion(await listProjectVersions(project.id, loaders, server.mcVersion))
      }
      if (!version || !primaryFile(version)) {
        throw new SabakanError('noCompatibleVersion', project.title)
      }
      plan.push({ title: project.title, version })
      for (const dep of version.dependencies) {
        if (dep.dependency_type !== 'required') continue
        queue.push({
          projectId: dep.project_id ?? undefined,
          versionId: dep.version_id ?? undefined,
          root: false
        })
      }
    }

    await mkdir(this.modsDir(server.dir), { recursive: true })
    for (const { title, version } of plan) {
      const file = primaryFile(version)!
      const dest = join(this.modsDir(server.dir), safeJarName(file.filename))
      await downloadFile(file.url, dest, {
        sha512: file.hashes.sha512,
        sha1: file.hashes.sha512 ? undefined : file.hashes.sha1,
        size: file.size
      })
      this.byHash.set(file.hashes.sha1 ?? '', version)
      result.installed.push(title)
    }
    for (const { title, file } of toEnable) {
      await this.setEnabled(server.dir, file, true)
      result.installed.push(title)
    }
    return result
  }

  /** ログに出た Mod ID（fabric-api など）を Modrinth で探して入れる */
  async installByModId(server: ModServer, modId: string): Promise<ModInstallResult> {
    if (!isSafeModrinthId(modId)) throw new SabakanError('invalidInput', 'mod id')
    // 無効にしてあるだけなら、ダウンロードせずに有効に戻す
    const wanted = canonicalModId(modId)
    const disabled = (await this.scan(server.dir)).find(
      (m) => !m.enabled && m.jar.provides.some((id) => canonicalModId(id) === wanted)
    )
    if (disabled) {
      await this.setEnabled(server.dir, disabled.file, true)
      return { installed: [disabled.jar.name ?? wanted], skippedClientOnly: [] }
    }
    modId = wanted
    const direct = await getProject(modId)
    if (direct) return this.install(server, direct.id)
    const { hits } = await searchMods({
      query: modId,
      type: server.type,
      mcVersion: server.mcVersion,
      offset: 0,
      limit: 5
    })
    const hit = hits.find((h) => h.slug === modId) ?? hits[0]
    if (!hit) throw new SabakanError('notFound', modId)
    return this.install(server, hit.project_id)
  }

  /** 新しいバージョンがある Mod をまとめて更新する */
  async update(server: ModServer): Promise<ModUpdateResult> {
    const { mods } = await this.list(server)
    const result: ModUpdateResult = { updated: [], failed: [] }
    for (const mod of mods) {
      if (!mod.update || !mod.enabled) continue
      const name = mod.name ?? mod.file
      try {
        const version = await getVersion(mod.update.versionId)
        const file = primaryFile(version)
        if (!file) throw new Error('no file')
        const newName = safeJarName(file.filename)
        const dest = join(this.modsDir(server.dir), newName)
        await downloadFile(file.url, dest, {
          sha512: file.hashes.sha512,
          sha1: file.hashes.sha512 ? undefined : file.hashes.sha1,
          size: file.size
        })
        if (newName.toLowerCase() !== mod.file.toLowerCase()) {
          await rm(join(this.modsDir(server.dir), mod.file), { force: true })
        }
        result.updated.push(name)
      } catch {
        result.failed.push(name)
      }
    }
    return result
  }

  private async existingFile(dir: string, file: string): Promise<string> {
    if (!isModFileName(file)) throw new SabakanError('invalidInput', 'file')
    const path = join(this.modsDir(dir), file)
    try {
      if ((await stat(path)).isFile()) return path
    } catch {
      // 下で notFound
    }
    throw new SabakanError('notFound', file)
  }

  async setEnabled(dir: string, file: string, enabled: boolean): Promise<void> {
    const path = await this.existingFile(dir, file)
    const isEnabled = !file.toLowerCase().endsWith(DISABLED_SUFFIX)
    if (isEnabled === enabled) return
    const next = enabled ? file.slice(0, -DISABLED_SUFFIX.length) : `${file}${DISABLED_SUFFIX}`
    await rename(path, join(this.modsDir(dir), next))
  }

  async remove(dir: string, file: string, trash: (path: string) => Promise<void>): Promise<void> {
    await trash(await this.existingFile(dir, file))
  }

  /**
   * 手で選んだ jar を mods フォルダにコピーする。
   * クライアント専用とわかる jar は入れない（force のときは入れて、kept に SHA-1 を返す）
   */
  async addFiles(
    server: ModServer,
    paths: string[],
    force = false
  ): Promise<ModAddResult & { kept: string[] }> {
    const candidates: { path: string; mod: LocalMod }[] = []
    for (const path of paths.slice(0, 200)) {
      if (typeof path !== 'string' || extname(path).toLowerCase() !== '.jar') continue
      const s = await stat(path).catch(() => null)
      if (!s?.isFile() || s.size > MAX_JAR_BYTES) continue
      const jar = await readJarInfo(path).catch(() => EMPTY_JAR)
      const file = safeJarName(basename(path))
      candidates.push({
        path,
        mod: { file, enabled: true, size: s.size, sha1: await sha1OfFile(path), jar }
      })
    }
    if (candidates.length === 0) throw new SabakanError('invalidInput', 'jar')
    // Modrinth の情報も使って見分ける（オフラインなら jar の情報だけ）
    await this.identify(candidates.map((c) => c.mod))

    const result: ModAddResult & { kept: string[] } = { added: [], skippedClientOnly: [], kept: [] }
    await mkdir(this.modsDir(server.dir), { recursive: true })
    for (const { path, mod } of candidates) {
      const clientOnly = this.isClientOnlyMod(mod)
      if (clientOnly && !force) {
        result.skippedClientOnly.push({ name: this.displayName(mod), path })
        continue
      }
      await copyFile(path, join(this.modsDir(server.dir), mod.file))
      result.added.push(mod.file)
      if (clientOnly) result.kept.push(mod.sha1)
    }
    return result
  }

  private displayName(mod: LocalMod): string {
    const version = this.byHash.get(mod.sha1)
    const project = version ? this.projects.get(version.project_id) : undefined
    return project?.title ?? mod.jar.name ?? mod.jar.modId ?? mod.file
  }

  /** 有効なクライアント専用 Mod（includeKept が false なら「使う」と決めたものは除く） */
  private async clientOnlyTargets(server: ModServer, includeKept: boolean): Promise<LocalMod[]> {
    const mods = (await this.scan(server.dir)).filter((m) => m.enabled)
    await this.identify(mods)
    const keep = new Set(server.keep ?? [])
    return mods.filter((m) => this.isClientOnlyMod(m) && (includeKept || !keep.has(m.sha1)))
  }

  /**
   * クライアント専用とわかっている Mod を無効にする。
   * includeKept: 本人が「使う」と決めたものも無効にする（画面のボタンから明示的に押したとき）
   */
  async disableClientOnly(
    server: ModServer,
    includeKept = true
  ): Promise<{ names: string[]; sha1s: string[] }> {
    const targets = await this.clientOnlyTargets(server, includeKept)
    for (const mod of targets) await this.setEnabled(server.dir, mod.file, false)
    return { names: targets.map((m) => this.displayName(m)), sha1s: targets.map((m) => m.sha1) }
  }

  /** そのファイルがクライアント専用なら SHA-1 を返す（有効にしたとき「使う」と覚えるため） */
  async clientOnlySha1(server: ModServer, file: string): Promise<string | null> {
    const mod = (await this.scan(server.dir)).find((m) => m.file === file)
    if (!mod) return null
    await this.identify([mod])
    return this.isClientOnlyMod(mod) ? mod.sha1 : null
  }

  /**
   * 起動前のチェック：有効な Mod が必要としているのに、入っていない前提 Mod。
   * 起動するときに自動で無効にするクライアント専用 Mod は数えない
   */
  async missingDependencies(server: ModServer): Promise<MissingDependency[]> {
    const all = await this.scan(server.dir)
    const enabled = all.filter((m) => m.enabled)
    await this.identify(enabled)
    const keep = new Set(server.keep ?? [])
    const active = enabled.filter(
      (m) =>
        !(this.isClientOnlyMod(m) && !keep.has(m.sha1)) &&
        loaderMatches(server.type, server.mcVersion, m.jar.loaders)
    )
    const provided = new Set(BUILTIN_MOD_IDS)
    for (const mod of active) mod.jar.provides.forEach((id) => provided.add(canonicalModId(id)))

    const missing = new Map<string, MissingDependency>()
    for (const mod of active) {
      // Fabric と Forge の両方に対応した jar は、Fabric 以外のサーバーでは前提 Mod を見ない
      const dual = mod.jar.loaders.includes('fabric') && mod.jar.loaders.length > 1
      if (dual && server.type !== 'fabric') continue
      for (const raw of mod.jar.depends) {
        const id = canonicalModId(raw)
        if (provided.has(id)) continue
        const entry = missing.get(id) ?? {
          modId: id,
          requiredBy: [],
          disabled: all.some(
            (m) => !m.enabled && m.jar.provides.some((p) => canonicalModId(p) === id)
          )
        }
        const name = this.displayName(mod)
        if (!entry.requiredBy.includes(name)) entry.requiredBy.push(name)
        missing.set(id, entry)
      }
    }
    return [...missing.values()]
  }

  /**
   * 有効な Mod の jar を zip にまとめる（ギガファイル便などで友達に送る用）。
   * サーバー専用とわかっている Mod は入れない
   */
  async zipMods(
    server: ModServer,
    dest: string,
    readme: { name: string; text: string }
  ): Promise<{ count: number; skipped: string[] }> {
    const mods = (await this.scan(server.dir)).filter((m) => m.enabled)
    await this.identify(mods)
    const serverOnly = mods.filter((m) => {
      const version = this.byHash.get(m.sha1)
      return version && this.projects.get(version.project_id)?.client_side === 'unsupported'
    })
    const include = mods.filter((m) => !serverOnly.includes(m))
    if (include.length === 0) throw new SabakanError('invalidInput', 'mods')

    // サーバーフォルダの中に一時フォルダを作り、jar をリンク（できなければコピー）してまとめる
    const staging = await mkdtemp(join(server.dir, '.sabakan-zip-'))
    try {
      await mkdir(join(staging, 'mods'))
      for (const mod of include) {
        const from = join(this.modsDir(server.dir), mod.file)
        const to = join(staging, 'mods', mod.file)
        await link(from, to).catch(() => copyFile(from, to))
      }
      // メモ帳で文字化けしないように BOM を付ける
      await writeFile(join(staging, readme.name), `\uFEFF${readme.text}`, 'utf8')
      await createZip(dest, staging, ['mods', readme.name])
    } finally {
      await rm(staging, { recursive: true, force: true })
    }
    return { count: include.length, skipped: serverOnly.map((m) => this.displayName(m)) }
  }

  /** Modrinth で見つかった Mod の情報（友達用パックの書き出しに使う） */
  async modrinthFiles(server: ModServer): Promise<{
    found: { version: MrVersion; project?: MrProject; sha1: string; size: number }[]
    manual: string[]
  }> {
    const mods = (await this.scan(server.dir)).filter((m) => m.enabled)
    if (!(await this.identify(mods))) throw new SabakanError('network', 'modrinth')
    const found: { version: MrVersion; project?: MrProject; sha1: string; size: number }[] = []
    const manual: string[] = []
    for (const mod of mods) {
      const version = this.byHash.get(mod.sha1)
      if (version) {
        found.push({
          version,
          project: this.projects.get(version.project_id),
          sha1: mod.sha1,
          size: mod.size
        })
      } else {
        manual.push(mod.jar.name ?? mod.file)
      }
    }
    return { found, manual }
  }
}

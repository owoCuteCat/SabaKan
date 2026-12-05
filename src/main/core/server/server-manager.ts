import { randomUUID } from 'crypto'
import { EventEmitter } from 'events'
import { existsSync, readdirSync } from 'fs'
import { mkdir, readFile, rm, writeFile } from 'fs/promises'
import { totalmem } from 'os'
import { join } from 'path'
import {
  DEFAULT_BACKUP,
  isBackupSettings,
  type BackupInfo,
  type BackupKind,
  type BackupSettings
} from '../../../shared/backups'
import { isValidShareAddress, SHARE_METHODS } from '../../../shared/connection'
import type {
  ExportResult,
  ModAddResult,
  ModInstallResult,
  ModList,
  ModpackInfo,
  ModSearchResult,
  ModsZipResult,
  ModUpdateResult,
  PackImportResult,
  StartCheck
} from '../../../shared/mods'
import {
  AVAILABLE_SERVER_TYPES,
  isLoaderType,
  isValidIp,
  isValidPlayerName,
  memoryLimits,
  SERVER_NAME_MAX,
  type CreateProgress,
  type CreateServerOptions,
  type ExitInfo,
  type GameVersion,
  type LaunchTarget,
  type LoaderType,
  type LogLine,
  type PlayerListChange,
  type PlayerLists,
  type PlayerProfile,
  type ServerMeta,
  type ServerOptionsPatch,
  type ServerSettings,
  type ServerSettingsPatch,
  type ServerSummary,
  type ServerType
} from '../../../shared/servers'
import { SabakanError } from '../errors'
import { downloadFile } from '../http'
import { normalizeJavaMajor } from '../java/java-version'
import type { JavaManager } from '../java/java-manager'
import type { ModManager, ModServer } from '../mods/mod-manager'
import {
  buildFriendPack,
  importServerPack,
  installMrpack,
  packTarget,
  readMrpack,
  serverFiles,
  type MrpackIndex
} from '../mods/packs'
import { lookupProfile } from '../mojang'
import { ConnectionManager } from '../network/connection'
import { isPortFree } from '../network/lan'
import { serversRoot } from '../paths'
import { runInstaller, type LoaderPlan, type LoaderProvider } from '../providers/loader'
import { log4jMitigation, type VanillaProvider } from '../providers/vanilla'
import { createBackup, deleteBackup, listBackups, pruneBackups, restoreBackup } from './backups'
import { buildLaunchArgs, writeInitialFiles } from './launch'
import {
  editPlayerFile,
  isAlreadyApplied,
  offlineUuid,
  PLAYER_FILES,
  playerCommand,
  readPlayerLists
} from './players'
import { ServerRuntime } from './server-runtime'
import { readPropertiesFile, updatePropertiesFile, worldExists } from './server-settings'
import {
  createUniqueDir,
  folderSlug,
  readServerProperties,
  scanServers,
  writeMeta
} from './server-store'

interface Entry {
  dir: string
  meta: ServerMeta
  runtime: ServerRuntime
  backingUp: boolean
  /** 自動で再起動した時刻（直近のものだけ） */
  crashTimes: number[]
  restartTimer?: NodeJS.Timeout
  restartAt?: number
  backupTimer?: NodeJS.Timeout
  /** 起動するときに自動で無効にしたクライアント専用 Mod */
  autoDisabledMods?: string[]
}

/** 「使う」と決めたクライアント専用 Mod を覚えておく数の上限 */
const MAX_KEEP_MODS = 500

/** 動いているサーバーにコマンドを送ったあと、ファイルに反映されるまで待つ最大の時間 */
const COMMAND_APPLY_TIMEOUT_MS = 5000
/** 異常終了してから、自動で再起動するまでの時間 */
const RESTART_DELAY_MS = 10_000
/** この時間の中で MAX_RESTARTS 回より多く落ちたら、自動で再起動するのをやめる */
const RESTART_WINDOW_MS = 10 * 60_000
const MAX_RESTARTS = 3
/** バックアップの前に、ワールドの保存が終わるのを待つ最大の時間 */
const SAVE_TIMEOUT_MS = 60_000
const SAVED = /Saved the game|Saved the world|All dimensions are saved/i

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function readTextOrEmpty(file: string): Promise<string> {
  try {
    return await readFile(file, 'utf8')
  } catch {
    return ''
  }
}

/** ファイルの中身が変わるまで待つ（変わらなくても時間が来たら終わる） */
async function waitForChange(file: string, before: string, timeoutMs: number): Promise<void> {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    await sleep(200)
    if ((await readTextOrEmpty(file)) !== before) return
  }
}

export function backupSettingsOf(meta: ServerMeta): BackupSettings {
  return meta.backup ?? DEFAULT_BACKUP
}

/** すべてのサーバーの作成・起動・停止・設定をまとめて管理する */
export class ServerManager extends EventEmitter<{
  changed: [ServerSummary]
  removed: [string]
  log: [string, LogLine[]]
}> {
  private readonly entries = new Map<string, Entry>()
  private creating = false
  /** 開いた Mod パック（token → パス） */
  private readonly packs = new Map<string, { path: string; index: MrpackIndex }>()
  /** 終了前に待つ処理（止めたときのバックアップなど） */
  private readonly tasks = new Set<Promise<unknown>>()

  constructor(
    private readonly java: JavaManager,
    private readonly vanilla: VanillaProvider,
    private readonly loaders: Record<LoaderType, LoaderProvider>,
    private readonly mods: ModManager,
    private readonly connection = new ConnectionManager(),
    private readonly root = serversRoot()
  ) {
    super()
    this.connection.on('changed', (id) => {
      const entry = this.entries.get(id)
      if (entry) this.emitChanged(entry)
    })
  }

  /** フォルダを見直して一覧を作り直す（動いているサーバーはそのまま） */
  async refresh(): Promise<ServerSummary[]> {
    const found = await scanServers(this.root)
    const seen = new Set<string>()
    for (const { dir, meta } of found) {
      seen.add(meta.id)
      const existing = this.entries.get(meta.id)
      if (existing) {
        if (existing.runtime.state === 'stopped') Object.assign(existing, { dir, meta })
      } else {
        this.addEntry(dir, meta)
      }
    }
    for (const [id, entry] of this.entries) {
      if (!seen.has(id) && entry.runtime.state === 'stopped' && !entry.restartTimer) {
        this.entries.delete(id)
      }
    }
    return this.list()
  }

  list(): ServerSummary[] {
    return [...this.entries.values()]
      .sort((a, b) => a.meta.createdAt.localeCompare(b.meta.createdAt))
      .map((e) => this.summarize(e))
  }

  listVersions(type: ServerType): Promise<GameVersion[]> {
    if (!AVAILABLE_SERVER_TYPES.includes(type)) {
      throw new SabakanError('invalidInput', `type ${String(type)}`)
    }
    return isLoaderType(type) ? this.loaders[type].listVersions() : this.vanilla.listVersions()
  }

  logs(id: string): LogLine[] {
    return this.get(id).runtime.logs
  }

  hasRunning(): boolean {
    return [...this.entries.values()].some((e) => e.runtime.state !== 'stopped')
  }

  /* ---------- 作成 ---------- */

  /** Mod パック（.mrpack）を開いて、中身を確かめる */
  async openModpack(path: string): Promise<ModpackInfo> {
    const index = await readMrpack(path)
    const target = packTarget(index.dependencies)
    if (!AVAILABLE_SERVER_TYPES.includes(target.type)) {
      throw new SabakanError('invalidPack', target.type)
    }
    const versions = await this.listVersions(target.type)
    if (!versions.some((v) => v.id === target.mcVersion)) {
      throw new SabakanError('noCompatibleVersion', `${target.type} ${target.mcVersion}`)
    }
    const token = randomUUID()
    this.packs.set(token, { path, index })
    return {
      token,
      name: index.name,
      version: typeof index.versionId === 'string' ? index.versionId.slice(0, 50) : undefined,
      summary: typeof index.summary === 'string' ? index.summary.slice(0, 300) : undefined,
      ...target,
      fileCount: serverFiles(index).length
    }
  }

  async create(
    options: CreateServerOptions,
    onProgress: (progress: CreateProgress) => void
  ): Promise<ServerSummary> {
    if (this.creating) throw new SabakanError('busy')
    this.creating = true
    try {
      const name = options.name.trim()
      const ownerName = options.ownerName?.trim() || undefined
      const limits = memoryLimits(Math.floor(totalmem() / 1024 / 1024))
      const pack = options.modpackToken ? this.packs.get(options.modpackToken) : undefined
      if (options.modpackToken && !pack) throw new SabakanError('invalidPack', 'token')
      const target = pack ? packTarget(pack.index.dependencies) : undefined
      const type = target?.type ?? options.type
      const mcVersion = target?.mcVersion ?? options.mcVersion

      if (!options.eulaAccepted) throw new SabakanError('eulaNotAccepted')
      if (!name || name.length > SERVER_NAME_MAX) throw new SabakanError('invalidInput', 'name')
      if (!AVAILABLE_SERVER_TYPES.includes(type)) {
        throw new SabakanError('invalidInput', `type ${type}`)
      }
      if (
        !Number.isInteger(options.memoryMB) ||
        options.memoryMB < limits.min ||
        options.memoryMB > limits.max
      ) {
        throw new SabakanError('invalidInput', 'memory')
      }
      if (ownerName && !isValidPlayerName(ownerName)) {
        throw new SabakanError('invalidInput', 'owner')
      }
      if (options.whitelist && !ownerName) throw new SabakanError('invalidInput', 'whitelist')

      let owner: PlayerProfile | null = null
      if (ownerName) {
        owner = await lookupProfile(ownerName)
        if (!owner) throw new SabakanError('playerNotFound', ownerName)
      }

      const resolved = await this.vanilla.resolve(mcVersion)
      const plan = isLoaderType(type)
        ? await this.loaders[type].plan(mcVersion, target?.loaderVersion)
        : undefined
      const javaMajor = normalizeJavaMajor(resolved.javaMajor)

      onProgress({ step: 'java' })
      const javaExe = await this.java.ensure(javaMajor, (received, total) =>
        onProgress({ step: 'java', received, total })
      )

      onProgress({ step: 'server' })
      const dir = await createUniqueDir(this.root, folderSlug(name))
      try {
        let launch: LaunchTarget | undefined
        if (!plan || plan.needsVanillaServerJar) {
          await downloadFile(resolved.server.url, join(dir, 'server.jar'), {
            sha1: resolved.server.sha1,
            size: resolved.server.size,
            onProgress: (received, total) => onProgress({ step: 'server', received, total })
          })
        }
        if (plan) launch = await this.installLoader(dir, plan, javaExe, onProgress)

        if (pack) {
          onProgress({ step: 'modpack' })
          await installMrpack(pack.path, pack.index, dir, (done, total) =>
            onProgress({ step: 'modpack', received: done, total })
          )
        }

        onProgress({ step: 'configure' })
        const mitigation = log4jMitigation(mcVersion)
        let jvmArgs = mitigation.jvmArgs
        if (plan && !plan.useVanillaLog4jConfig) {
          // Forge などはログ設定を差し替えず、検索機能を止めるオプションだけ付ける
          jvmArgs = mitigation.jvmArgs.length > 0 ? ['-Dlog4j2.formatMsgNoLookups=true'] : []
        } else if (mitigation.configFile) {
          await downloadFile(mitigation.configFile.url, join(dir, mitigation.configFile.fileName), {
            sha1: mitigation.configFile.sha1
          })
        }
        await writeInitialFiles(dir, {
          name,
          owner,
          whitelist: options.whitelist,
          agreedAt: new Date()
        })
        if (plan) await mkdir(join(dir, 'mods'), { recursive: true })

        const meta: ServerMeta = {
          schemaVersion: 1,
          id: randomUUID(),
          name,
          type,
          mcVersion,
          loaderVersion: plan?.loaderVersion,
          launch,
          javaMajor,
          memoryMB: { min: Math.min(1024, options.memoryMB), max: options.memoryMB },
          extraJvmArgs: jvmArgs,
          createdAt: new Date().toISOString(),
          modpack: pack
            ? {
                name: pack.index.name,
                version:
                  typeof pack.index.versionId === 'string'
                    ? pack.index.versionId.slice(0, 50)
                    : undefined
              }
            : undefined
        }
        await writeMeta(dir, meta)
        if (options.modpackToken) this.packs.delete(options.modpackToken)
        const entry = this.addEntry(dir, meta)
        this.emitChanged(entry)
        return this.summarize(entry)
      } catch (error) {
        // 途中で失敗したら、作りかけのフォルダを残さない
        await rm(dir, { recursive: true, force: true })
        throw error
      }
    } finally {
      this.creating = false
    }
  }

  /** Mod ローダーのインストーラーを取ってきて動かし、起動方法を返す */
  private async installLoader(
    dir: string,
    plan: LoaderPlan,
    javaExe: string,
    onProgress: (progress: CreateProgress) => void
  ): Promise<LaunchTarget> {
    // Fabric はバニラの jar を「サーバーのダウンロード」で取るので、インストーラーは次の段階で取る
    const step = plan.needsVanillaServerJar ? 'loader' : 'server'
    onProgress({ step })
    const installer = join(dir, plan.installer.fileName)
    await downloadFile(plan.installer.url, installer, {
      sha256: plan.installer.sha256,
      onProgress: (received, total) => onProgress({ step, received, total })
    })

    onProgress({ step: 'loader' })
    await runInstaller({ javaExe, jar: plan.installer.fileName, args: plan.installArgs, cwd: dir })

    // インストーラーとそのログは、もう使わないので消す
    await Promise.all(
      [plan.installer.fileName, `${plan.installer.fileName}.log`, 'installer.log'].map((f) =>
        rm(join(dir, f), { force: true })
      )
    )
    const launch = plan.findLaunchTarget(dir)
    if (!launch) throw new SabakanError('installFailed', 'launch file not found')
    return launch
  }

  /* ---------- 起動・停止 ---------- */

  async start(id: string, options: { auto?: boolean } = {}): Promise<ServerSummary> {
    const entry = this.get(id)
    if (entry.runtime.state !== 'stopped') throw new SabakanError('alreadyRunning')
    // ポートの取り合いを避けるため、同時に動かせるのは1台まで
    const other = [...this.entries.values()].find(
      (e) => e !== entry && e.runtime.state !== 'stopped'
    )
    if (other) throw new SabakanError('alreadyRunning', other.meta.name)
    if (entry.backingUp) throw new SabakanError('busy')

    this.cancelRestart(entry)
    // 自分で起動したときは、自動再起動の回数を数え直す
    if (!options.auto) entry.crashTimes = []

    entry.runtime.beginStarting()
    let port: number
    try {
      if (!options.auto) entry.autoDisabledMods = undefined
      await this.disableClientModsOnStart(entry)
      port = readServerProperties(entry.dir).port
      if (!(await isPortFree(port))) throw new SabakanError('portInUse', String(port))
      const javaExe = await this.java.ensure(entry.meta.javaMajor)
      entry.meta = { ...entry.meta, lastStartedAt: new Date().toISOString() }
      await writeMeta(entry.dir, entry.meta)
      entry.runtime.spawn(javaExe, buildLaunchArgs(entry.meta), entry.dir)
    } catch (error) {
      entry.runtime.abortStarting()
      throw error
    }
    this.scheduleBackups(entry)
    void this.openConnection(entry, port)
    return this.summarize(entry)
  }

  /**
   * 起動の直前に、クライアント専用とわかる Mod を無効にする（入れたままだと起動できないことがある）。
   * うまく調べられなくても起動は止めない
   */
  private async disableClientModsOnStart(entry: Entry): Promise<void> {
    if (!isLoaderType(entry.meta.type)) return
    try {
      const { names } = await this.mods.disableClientOnly(this.modServer(entry.meta.id), false)
      if (names.length === 0) return
      entry.autoDisabledMods = names
      entry.runtime.note(`Disabled client-only mods: ${names.join(', ')}`)
    } catch {
      // 調べられなかったときはそのまま起動する
    }
  }

  /** 起動ボタンを押したときのチェック（足りない前提 Mod） */
  async checkStart(id: string): Promise<StartCheck> {
    const entry = this.get(id)
    if (!isLoaderType(entry.meta.type)) return { missing: [] }
    return { missing: await this.mods.missingDependencies(this.modServer(id)) }
  }

  stop(id: string): void {
    const entry = this.get(id)
    // 自動再起動を待っているときは、それをやめる
    if (entry.runtime.state === 'stopped' && entry.restartTimer) {
      this.cancelRestart(entry)
      entry.crashTimes = []
      this.emitChanged(entry)
      return
    }
    entry.crashTimes = []
    entry.runtime.stop()
  }

  sendCommand(id: string, command: string): void {
    const text = command.trim().replace(/^\//, '')
    if (!text || text.length > 1000 || /[\r\n]/.test(text)) {
      throw new SabakanError('invalidInput', 'command')
    }
    if (!this.get(id).runtime.send(text)) throw new SabakanError('notRunning')
  }

  private cancelRestart(entry: Entry): void {
    clearTimeout(entry.restartTimer)
    entry.restartTimer = undefined
    entry.restartAt = undefined
  }

  /** サーバーが終わったとき：自動再起動・止めたときのバックアップ・ポートを閉じる */
  private onExit(entry: Entry, info: ExitInfo, wasRunning: boolean): void {
    clearInterval(entry.backupTimer)
    entry.backupTimer = undefined
    void this.connection.close(entry.meta.id)

    if (info.crashed && wasRunning && entry.meta.autoRestart !== false) {
      const now = Date.now()
      entry.crashTimes = [...entry.crashTimes.filter((t) => now - t < RESTART_WINDOW_MS), now]
      if (entry.crashTimes.length <= MAX_RESTARTS) {
        entry.runtime.note(
          `Crashed. Restarting automatically in ${RESTART_DELAY_MS / 1000} seconds ` +
            `(${entry.crashTimes.length}/${MAX_RESTARTS})`
        )
        entry.restartAt = now + RESTART_DELAY_MS
        entry.restartTimer = setTimeout(() => {
          entry.restartTimer = undefined
          entry.restartAt = undefined
          this.start(entry.meta.id, { auto: true }).catch((error: unknown) => {
            entry.runtime.note(`Automatic restart failed: ${(error as Error).message}`)
            this.emitChanged(entry)
          })
        }, RESTART_DELAY_MS)
      } else {
        entry.runtime.note('Crashed again soon after restarting. Automatic restart stopped.')
      }
      this.emitChanged(entry)
      return
    }
    if (!info.crashed && wasRunning && backupSettingsOf(entry.meta).onStop) {
      this.track(this.backup(entry.meta.id, 'stop').catch(() => undefined))
    }
  }

  private track(task: Promise<unknown>): void {
    this.tasks.add(task)
    void task.finally(() => this.tasks.delete(task))
  }

  /* ---------- 友達とつなぐ ---------- */

  private async openConnection(entry: Entry, port?: number): Promise<void> {
    await this.connection.open(entry.meta.id, {
      method: entry.meta.share ?? 'off',
      port: port ?? readServerProperties(entry.dir).port,
      playitAddress: entry.meta.playitAddress
    })
  }

  checkReach(id: string): Promise<unknown> {
    this.get(id)
    return this.connection.checkReach(id)
  }

  async refreshPlayit(id: string): Promise<void> {
    this.get(id)
    await this.connection.refreshPlayit(id)
  }

  /* ---------- 設定 ---------- */

  async getSettings(id: string): Promise<ServerSettings> {
    const entry = this.get(id)
    const props = await readPropertiesFile(entry.dir)
    return {
      name: entry.meta.name,
      memoryMB: entry.meta.memoryMB.max,
      properties: [...props.entries()],
      hasWorld: worldExists(entry.dir, props)
    }
  }

  async updateSettings(id: string, patch: ServerSettingsPatch): Promise<ServerSettings> {
    const entry = this.get(id)
    // 動いている間に書き換えると、サーバーに上書きされることがあるので止めてから
    if (entry.runtime.state !== 'stopped') throw new SabakanError('mustStop')

    let meta = entry.meta
    if (patch.name !== undefined) {
      const name = patch.name.trim()
      if (!name || name.length > SERVER_NAME_MAX) throw new SabakanError('invalidInput', 'name')
      meta = { ...meta, name }
    }
    if (patch.memoryMB !== undefined) {
      const limits = memoryLimits(Math.floor(totalmem() / 1024 / 1024))
      const mb = patch.memoryMB
      if (!Number.isInteger(mb) || mb < limits.min || mb > limits.max) {
        throw new SabakanError('invalidInput', 'memory')
      }
      meta = { ...meta, memoryMB: { min: Math.min(1024, mb), max: mb } }
    }
    if (patch.properties && Object.keys(patch.properties).length > 0) {
      await updatePropertiesFile(entry.dir, patch.properties)
    }
    if (meta !== entry.meta) {
      await writeMeta(entry.dir, meta)
      entry.meta = meta
    }
    this.emitChanged(entry)
    return this.getSettings(id)
  }

  /** 自動再起動・バックアップ・つなぎ方（動いている間も変えられる） */
  async updateOptions(id: string, patch: ServerOptionsPatch): Promise<ServerSummary> {
    const entry = this.get(id)
    const meta = { ...entry.meta }
    if (patch.autoRestart !== undefined) {
      if (typeof patch.autoRestart !== 'boolean') throw new SabakanError('invalidInput', 'restart')
      meta.autoRestart = patch.autoRestart
    }
    if (patch.backup !== undefined) {
      if (!isBackupSettings(patch.backup)) throw new SabakanError('invalidInput', 'backup')
      meta.backup = { ...patch.backup }
    }
    if (patch.share !== undefined) {
      if (!SHARE_METHODS.includes(patch.share)) throw new SabakanError('invalidInput', 'share')
      meta.share = patch.share
    }
    if (patch.playitAddress !== undefined) {
      if (patch.playitAddress === null) delete meta.playitAddress
      else {
        const address = patch.playitAddress.trim().toLowerCase()
        if (!isValidShareAddress(address)) throw new SabakanError('invalidInput', 'address')
        meta.playitAddress = address
      }
    }
    const reconnect =
      meta.share !== entry.meta.share || meta.playitAddress !== entry.meta.playitAddress
    const reschedule = meta.backup?.intervalHours !== entry.meta.backup?.intervalHours
    await writeMeta(entry.dir, meta)
    entry.meta = meta
    const { state } = entry.runtime
    if (state === 'starting' || state === 'running') {
      if (reconnect) void this.openConnection(entry)
      if (reschedule) this.scheduleBackups(entry)
    }
    this.emitChanged(entry)
    return this.summarize(entry)
  }

  /** ポートが使われていたとき：空いているポートに変える */
  async useFreePort(id: string): Promise<number> {
    const entry = this.get(id)
    if (entry.runtime.state !== 'stopped') throw new SabakanError('mustStop')
    const current = readServerProperties(entry.dir).port
    for (let port = 25565; port <= 25600; port++) {
      if (port === current) continue
      if (await isPortFree(port)) {
        await updatePropertiesFile(entry.dir, { 'server-port': String(port) })
        this.emitChanged(entry)
        return port
      }
    }
    throw new SabakanError('portInUse', 'no free port')
  }

  /** Java のバージョンを変える（Mod が新しい Java を必要としたとき） */
  async setJavaMajor(id: string, major: number): Promise<ServerSummary> {
    const entry = this.get(id)
    if (entry.runtime.state !== 'stopped') throw new SabakanError('mustStop')
    if (!Number.isInteger(major) || major < 8 || major > 30) {
      throw new SabakanError('invalidInput', 'java')
    }
    entry.meta = { ...entry.meta, javaMajor: normalizeJavaMajor(major) }
    await writeMeta(entry.dir, entry.meta)
    this.emitChanged(entry)
    return this.summarize(entry)
  }

  /* ---------- バックアップ ---------- */

  listBackups(id: string): Promise<BackupInfo[]> {
    return listBackups(this.get(id).dir)
  }

  /** バックアップを取る。動いているときは保存を止めてから取る */
  async backup(id: string, kind: BackupKind = 'manual'): Promise<BackupInfo> {
    const entry = this.get(id)
    if (entry.backingUp) throw new SabakanError('busy')
    const { runtime } = entry
    if (runtime.state === 'starting' || runtime.state === 'stopping') {
      throw new SabakanError('notReady')
    }
    entry.backingUp = true
    this.emitChanged(entry)
    try {
      let info: BackupInfo
      if (runtime.state === 'running') {
        const saved = runtime.waitForLine(SAVED, SAVE_TIMEOUT_MS)
        runtime.send('save-off')
        runtime.send('save-all flush')
        await saved
        try {
          info = await createBackup(entry.dir, kind)
        } finally {
          if (runtime.state === 'running') runtime.send('save-on')
        }
      } else {
        info = await createBackup(entry.dir, kind)
      }
      await pruneBackups(entry.dir, backupSettingsOf(entry.meta).keep)
      return info
    } finally {
      entry.backingUp = false
      this.emitChanged(entry)
    }
  }

  /** バックアップから戻す（今の状態も先にバックアップする） */
  async restoreBackup(id: string, file: string): Promise<void> {
    const entry = this.get(id)
    if (entry.runtime.state !== 'stopped' || entry.restartTimer) {
      throw new SabakanError('mustStop')
    }
    if (entry.backingUp) throw new SabakanError('busy')
    entry.backingUp = true
    this.emitChanged(entry)
    try {
      await createBackup(entry.dir, 'restore').catch((error: unknown) => {
        // 戻す前のワールドがまだないときは、取らずに進む
        if (!(error instanceof SabakanError && error.code === 'notFound')) throw error
      })
      await restoreBackup(entry.dir, file)
      await pruneBackups(entry.dir, backupSettingsOf(entry.meta).keep)
    } finally {
      entry.backingUp = false
      this.emitChanged(entry)
    }
  }

  async deleteBackup(id: string, file: string): Promise<void> {
    await deleteBackup(this.get(id).dir, file)
  }

  private scheduleBackups(entry: Entry): void {
    clearInterval(entry.backupTimer)
    entry.backupTimer = undefined
    const hours = backupSettingsOf(entry.meta).intervalHours
    if (hours <= 0) return
    entry.backupTimer = setInterval(
      () => {
        if (entry.runtime.state !== 'running' || entry.backingUp) return
        this.track(this.backup(entry.meta.id, 'auto').catch(() => undefined))
      },
      hours * 60 * 60 * 1000
    )
  }

  /* ---------- Mod ---------- */

  private modServer(id: string): ModServer {
    const entry = this.get(id)
    if (!isLoaderType(entry.meta.type)) throw new SabakanError('notFound', 'mods')
    return {
      dir: entry.dir,
      type: entry.meta.type,
      mcVersion: entry.meta.mcVersion,
      keep: entry.meta.keepMods
    }
  }

  /** Mod を変える操作は、止まっているときだけ（動いている間は jar が使われている） */
  private stoppedModServer(id: string): ModServer {
    const entry = this.get(id)
    if (entry.runtime.state !== 'stopped') throw new SabakanError('mustStop')
    return this.modServer(id)
  }

  private afterModChange(id: string): void {
    const entry = this.entries.get(id)
    if (entry) this.emitChanged(entry)
  }

  listMods(id: string): Promise<ModList> {
    return this.mods.list(this.modServer(id))
  }

  searchMods(id: string, query: string, offset: number): Promise<ModSearchResult> {
    return this.mods.search(this.modServer(id), query, offset)
  }

  async installMod(id: string, projectId: string): Promise<ModInstallResult> {
    const result = await this.mods.install(this.stoppedModServer(id), projectId)
    this.afterModChange(id)
    return result
  }

  async installModById(id: string, modId: string): Promise<ModInstallResult> {
    const result = await this.mods.installByModId(this.stoppedModServer(id), modId)
    this.afterModChange(id)
    return result
  }

  async setModEnabled(id: string, file: string, enabled: boolean): Promise<void> {
    const server = this.stoppedModServer(id)
    // クライアント専用の Mod を自分で有効にしたら、起動するときに無効にしないよう覚えておく
    const sha1 = await this.mods.clientOnlySha1(server, file).catch(() => null)
    await this.mods.setEnabled(server.dir, file, enabled)
    if (sha1) await this.updateKeepMods(id, enabled ? [sha1] : [], enabled ? [] : [sha1])
    this.afterModChange(id)
  }

  private async updateKeepMods(id: string, add: string[], remove: string[]): Promise<void> {
    const entry = this.get(id)
    const before = entry.meta.keepMods ?? []
    const next = [...new Set([...before.filter((h) => !remove.includes(h)), ...add])].slice(
      -MAX_KEEP_MODS
    )
    if (next.length === before.length && next.every((h, i) => h === before[i])) return
    entry.meta = { ...entry.meta, keepMods: next.length > 0 ? next : undefined }
    await writeMeta(entry.dir, entry.meta)
  }

  async removeMod(id: string, file: string, trash: (path: string) => Promise<void>): Promise<void> {
    await this.mods.remove(this.stoppedModServer(id).dir, file, trash)
    this.afterModChange(id)
  }

  async updateMods(id: string): Promise<ModUpdateResult> {
    const result = await this.mods.update(this.stoppedModServer(id))
    this.afterModChange(id)
    return result
  }

  /** jar を追加する。force のときはクライアント専用でも入れて、「使う」と覚えておく */
  async addModFiles(id: string, paths: string[], force = false): Promise<ModAddResult> {
    const { added, skippedClientOnly, kept } = await this.mods.addFiles(
      this.stoppedModServer(id),
      paths,
      force
    )
    if (kept.length > 0) await this.updateKeepMods(id, kept, [])
    this.afterModChange(id)
    return { added, skippedClientOnly }
  }

  /** includeKept: 「使う」と決めたものも無効にする（異常終了の直すボタンから） */
  async disableClientMods(id: string, includeKept = true): Promise<string[]> {
    const { names, sha1s } = await this.mods.disableClientOnly(
      this.stoppedModServer(id),
      includeKept
    )
    if (sha1s.length > 0) await this.updateKeepMods(id, [], sha1s)
    this.afterModChange(id)
    return names
  }

  /** 有効な Mod を zip にまとめて dest に保存する */
  async zipMods(
    id: string,
    dest: string,
    readme: { name: string; text: string }
  ): Promise<ModsZipResult> {
    const result = await this.mods.zipMods(this.modServer(id), dest, readme)
    return { file: dest, ...result }
  }

  /** 友達用の .mrpack を作って dest に保存する */
  async exportFriendPack(id: string, dest: string): Promise<ExportResult> {
    const server = this.modServer(id)
    const entry = this.get(id)
    const { found, manual } = await this.mods.modrinthFiles(server)
    const buffer = buildFriendPack({
      name: entry.meta.name,
      mcVersion: server.mcVersion,
      type: server.type,
      loaderVersion: entry.meta.loaderVersion,
      mods: found
    })
    await writeFile(dest, buffer)
    const included = found.filter((f) => f.project?.client_side !== 'unsupported').length
    return { file: dest, included, manual }
  }

  async importServerPack(id: string, zipPath: string): Promise<PackImportResult> {
    const server = this.stoppedModServer(id)
    const result = await importServerPack(zipPath, server.dir)
    this.afterModChange(id)
    return { imported: true, ...result }
  }

  /* ---------- ホワイトリスト / OP / BAN ---------- */

  playerLists(id: string): Promise<PlayerLists> {
    return readPlayerLists(this.get(id).dir)
  }

  async changePlayers(id: string, change: PlayerListChange): Promise<PlayerLists> {
    const entry = this.get(id)
    const { state } = entry.runtime
    if (state === 'starting' || state === 'stopping') throw new SabakanError('notReady')

    const lists = await readPlayerLists(entry.dir)
    if (isAlreadyApplied(lists, change)) return lists

    let target = change.target
    let profile: PlayerProfile | null = null
    if (change.action === 'add' && change.list !== 'bannedIps') {
      if (lists.onlineMode) {
        // 正規版のサーバーでは、Mojang に登録されている ID か確かめる
        profile = await lookupProfile(target)
        if (!profile) throw new SabakanError('playerNotFound', target)
      } else {
        profile = { id: offlineUuid(target), name: target }
      }
      target = profile.name
    }
    const resolved = { ...change, target }

    if (state === 'running') {
      const file = join(entry.dir, PLAYER_FILES[change.list])
      const before = await readTextOrEmpty(file)
      this.sendCommand(id, playerCommand(resolved))
      await waitForChange(file, before, COMMAND_APPLY_TIMEOUT_MS)
    } else {
      await editPlayerFile(entry.dir, resolved, profile)
    }
    return readPlayerLists(entry.dir)
  }

  async setWhitelist(id: string, enabled: boolean): Promise<PlayerLists> {
    const entry = this.get(id)
    const { state } = entry.runtime
    if (state === 'starting' || state === 'stopping') throw new SabakanError('notReady')
    if (state === 'running') {
      const file = join(entry.dir, 'server.properties')
      const before = await readTextOrEmpty(file)
      this.sendCommand(id, `whitelist ${enabled ? 'on' : 'off'}`)
      await waitForChange(file, before, COMMAND_APPLY_TIMEOUT_MS)
    } else {
      const value = String(enabled)
      await updatePropertiesFile(entry.dir, { 'white-list': value, 'enforce-whitelist': value })
    }
    return readPlayerLists(entry.dir)
  }

  /* ---------- フォルダ ---------- */

  /** 開いてよいフォルダ・ファイルのパス */
  async pathFor(
    id: string,
    target: 'server' | 'mods' | 'crashReport' | 'backups'
  ): Promise<string> {
    const entry = this.get(id)
    if (target === 'server') return entry.dir
    if (target === 'mods' || target === 'backups') {
      if (target === 'mods' && !isLoaderType(entry.meta.type)) {
        throw new SabakanError('notFound', 'mods')
      }
      const folder = join(entry.dir, target)
      await mkdir(folder, { recursive: true })
      return folder
    }
    const report = entry.runtime.lastExit?.crashReport
    const file = report && join(entry.dir, 'crash-reports', report)
    if (!file || !existsSync(file)) throw new SabakanError('notFound', 'crash report')
    return file
  }

  /** サーバーを削除する（フォルダはごみ箱へ） */
  async remove(id: string, trash: (dir: string) => Promise<void>): Promise<void> {
    const entry = this.get(id)
    if (entry.runtime.state !== 'stopped') throw new SabakanError('alreadyRunning')
    if (entry.backingUp) throw new SabakanError('busy')
    this.cancelRestart(entry)
    await trash(entry.dir)
    this.entries.delete(id)
    entry.runtime.removeAllListeners()
    this.emit('removed', id)
  }

  /** アプリ終了時：動いているサーバーを安全に止め、バックアップと開けたポートを片付ける */
  async stopAll(): Promise<void> {
    for (const e of this.entries.values()) this.cancelRestart(e)
    const running = [...this.entries.values()].filter((e) => e.runtime.state !== 'stopped')
    for (const e of running) e.runtime.stop()
    await Promise.all(running.map((e) => e.runtime.waitForExit()))
    await Promise.all([...this.tasks])
    await this.connection.closeAll()
  }

  private get(id: string): Entry {
    const entry = this.entries.get(id)
    if (!entry) throw new SabakanError('notFound', id)
    return entry
  }

  private addEntry(dir: string, meta: ServerMeta): Entry {
    const entry: Entry = {
      dir,
      meta,
      runtime: new ServerRuntime(),
      backingUp: false,
      crashTimes: []
    }
    entry.runtime.on('changed', () => this.emitChanged(entry))
    entry.runtime.on('log', (lines) => this.emit('log', entry.meta.id, lines))
    entry.runtime.on('exit', (info, { wasRunning }) => this.onExit(entry, info, wasRunning))
    this.entries.set(meta.id, entry)
    return entry
  }

  private emitChanged(entry: Entry): void {
    if (this.entries.get(entry.meta.id) === entry) this.emit('changed', this.summarize(entry))
  }

  private summarize(entry: Entry): ServerSummary {
    const { runtime } = entry
    const props = readServerProperties(entry.dir)
    return {
      meta: entry.meta,
      dir: entry.dir,
      state: runtime.state,
      startedAt: runtime.startedAt,
      players: [...runtime.players],
      maxPlayers: props.maxPlayers,
      port: props.port,
      modCount: isLoaderType(entry.meta.type) ? countMods(entry.dir) : undefined,
      lastExit: runtime.lastExit,
      connection: this.connection.status(entry.meta.id, entry.meta.share ?? 'off'),
      backingUp: entry.backingUp,
      restarts: entry.crashTimes.length,
      restartAt: entry.restartAt,
      autoDisabledMods: entry.autoDisabledMods
    }
  }
}

function countMods(dir: string): number {
  try {
    return readdirSync(join(dir, 'mods')).filter((f) => f.toLowerCase().endsWith('.jar')).length
  } catch {
    return 0
  }
}

/** 画面から来たプレイヤー操作を、決まった形に整える */
export function asPlayerListChange(value: unknown): PlayerListChange {
  const v = (value ?? {}) as Record<string, unknown>
  const lists = ['whitelist', 'ops', 'bannedPlayers', 'bannedIps']
  if (typeof v.list !== 'string' || !lists.includes(v.list)) {
    throw new SabakanError('invalidInput', 'list')
  }
  if (v.action !== 'add' && v.action !== 'remove') throw new SabakanError('invalidInput', 'action')
  const list = v.list as PlayerListChange['list']
  const target = typeof v.target === 'string' ? v.target.trim() : ''
  if (list === 'bannedIps') {
    if (!isValidIp(target)) throw new SabakanError('invalidInput', 'ip')
  } else if (v.action === 'add' ? !isValidPlayerName(target) : !/^[^\s]{1,64}$/.test(target)) {
    // 削除のときは、ほかのツールで登録された名前（Bedrock の「.」付きなど）も消せるようにする
    throw new SabakanError('invalidInput', 'name')
  }
  let reason: string | undefined
  if (typeof v.reason === 'string' && v.reason.trim()) {
    reason = v.reason.trim()
    if (reason.length > 200 || /[\r\n]/.test(reason))
      throw new SabakanError('invalidInput', 'reason')
  }
  return { list, action: v.action, target, reason }
}

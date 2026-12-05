import {
  app,
  clipboard,
  dialog,
  ipcMain,
  nativeTheme,
  shell,
  type BrowserWindow,
  type OpenDialogOptions,
  type SaveDialogOptions
} from 'electron'
import { totalmem } from 'os'
import { join } from 'path'
import type { BackupSettings } from '../shared/backups'
import { IPC, type AppInfo, type ExternalPage } from '../shared/ipc'
import type {
  CreateProgress,
  CreateServerOptions,
  ServerOptionsPatch,
  ServerSettingsPatch,
  ServerType,
  SystemInfo
} from '../shared/servers'
import { SabakanError, toResult } from './core/errors'
import { isSafeModrinthId } from './core/mods/modrinth'
import { getLanAddresses } from './core/network/lan'
import { PLAYIT_URLS } from './core/network/playit'
import { asPlayerListChange, type ServerManager } from './core/server/server-manager'
import { detectSystemLanguage, MAIN_TEXT } from './locale'
import { assertTrustedSender } from './security'
import type { SettingsStore } from './settings-store'
import type { Updater } from './updater'
import { resolveLanguage } from '../shared/settings'

interface Deps {
  settings: SettingsStore
  servers: ServerManager
  updater: Updater
  getWindow(): BrowserWindow | null
}

const LOADER_NAMES: Partial<Record<ServerType, string>> = {
  fabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge'
}

/** 画面から開けるページの URL（決まったものだけ） */
function externalUrl(page: ExternalPage): string {
  const p = (page ?? {}) as Partial<ExternalPage> & { slug?: unknown }
  if (p.kind === 'playitDownload') return PLAYIT_URLS.download
  if (p.kind === 'playitTunnels') return PLAYIT_URLS.tunnels
  if (p.kind === 'gigafile') return 'https://gigafile.nu/'
  if (p.kind === 'modrinth' && typeof p.slug === 'string' && isSafeModrinthId(p.slug)) {
    return `https://modrinth.com/mod/${p.slug}`
  }
  throw new SabakanError('invalidInput', 'page')
}

/** 画面から来た「いつでも変えられる設定」を、決まった形に整える */
function asOptionsPatch(value: unknown): ServerOptionsPatch {
  const v = (value ?? {}) as Record<string, unknown>
  const patch: ServerOptionsPatch = {}
  if (v.autoRestart !== undefined) patch.autoRestart = v.autoRestart === true
  if (v.backup !== undefined) {
    const b = (v.backup ?? {}) as Record<string, unknown>
    patch.backup = {
      intervalHours: Number(b.intervalHours),
      onStop: b.onStop === true,
      keep: Number(b.keep)
    } satisfies BackupSettings
  }
  if (v.share !== undefined) patch.share = asString(v.share, 'share') as ServerOptionsPatch['share']
  if (v.playitAddress !== undefined) {
    patch.playitAddress = v.playitAddress === null ? null : asString(v.playitAddress, 'address')
  }
  return patch
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new SabakanError('invalidInput', field)
  return value
}

/** 画面から来た作成オプションを、決まった形に整える（余計な項目は捨てる） */
function asCreateOptions(value: unknown): CreateServerOptions {
  const v = (value ?? {}) as Record<string, unknown>
  return {
    name: asString(v.name, 'name'),
    type: asString(v.type, 'type') as CreateServerOptions['type'],
    mcVersion: asString(v.mcVersion, 'mcVersion'),
    memoryMB: Number(v.memoryMB),
    ownerName: typeof v.ownerName === 'string' ? v.ownerName : undefined,
    whitelist: v.whitelist === true,
    eulaAccepted: v.eulaAccepted === true,
    modpackToken: typeof v.modpackToken === 'string' ? v.modpackToken : undefined
  }
}

/** 設定画面から来た変更を、決まった形に整える */
function asSettingsPatch(value: unknown): ServerSettingsPatch {
  const v = (value ?? {}) as Record<string, unknown>
  const patch: ServerSettingsPatch = {}
  if (v.name !== undefined) patch.name = asString(v.name, 'name')
  if (v.memoryMB !== undefined) patch.memoryMB = Number(v.memoryMB)
  if (v.properties !== undefined) {
    if (typeof v.properties !== 'object' || v.properties === null) {
      throw new SabakanError('invalidInput', 'properties')
    }
    const entries = Object.entries(v.properties as Record<string, unknown>)
    if (entries.length > 200) throw new SabakanError('invalidInput', 'properties')
    patch.properties = Object.fromEntries(entries.map(([k, val]) => [k, asString(val, k)]))
  }
  return patch
}

export function registerIpcHandlers({ settings, servers, updater, getWindow }: Deps): void {
  /** 安全確認つきでハンドラーを登録する */
  const handle = (channel: string, fn: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, (event, ...args) => {
      assertTrustedSender(event)
      return fn(...args)
    })
  }

  handle(IPC.settingsGet, () => settings.get())
  handle(IPC.settingsUpdate, (patch) => {
    const next = settings.update(patch)
    // テーマを変えると、画面の prefers-color-scheme とタイトルバーも切り替わる
    nativeTheme.themeSource = next.theme
    return next
  })

  handle(IPC.appGetInfo, (): AppInfo => ({
    version: app.getVersion(),
    systemLanguage: detectSystemLanguage()
  }))
  handle(IPC.appCopyText, (text) => clipboard.writeText(asString(text, 'text').slice(0, 2000)))
  handle(IPC.appOpenExternal, (page) =>
    toResult(() => shell.openExternal(externalUrl(page as ExternalPage)))
  )

  const text = (): (typeof MAIN_TEXT)[keyof typeof MAIN_TEXT] =>
    MAIN_TEXT[resolveLanguage(settings.get().language, detectSystemLanguage())]

  /** 保存の画面を出す（キャンセルしたら null） */
  const pickSavePath = async (options: SaveDialogOptions): Promise<string | null> => {
    const win = getWindow()
    const result = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
    return result.canceled || !result.filePath ? null : result.filePath
  }

  /** このアプリが保存したファイル（画面から「フォルダで表示」できるのはこれだけ） */
  const savedFiles = new Set<string>()
  handle(IPC.appShowSavedFile, (path) => {
    const file = asString(path, 'path')
    if (savedFiles.has(file)) shell.showItemInFolder(file)
  })

  const fileSafe = (name: string): string => name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'SabaKan'

  /** ファイルを選ぶ画面を出す（キャンセルしたら空） */
  const pickFiles = async (options: OpenDialogOptions): Promise<string[]> => {
    const win = getWindow()
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    return result.canceled ? [] : result.filePaths
  }

  handle(IPC.systemGetInfo, (): SystemInfo => ({
    totalMemoryMB: Math.floor(totalmem() / 1024 / 1024),
    lanAddresses: getLanAddresses()
  }))

  handle(IPC.versionsList, (type) => toResult(() => servers.listVersions(type as ServerType)))

  handle(IPC.serversList, () => toResult(() => servers.refresh()))

  handle(IPC.serversCreate, (options) =>
    toResult(() => {
      // 進み具合は 0.1 秒に1回まで（ダウンロード中に大量に送らないように）
      let lastSent = 0
      let lastStep = ''
      const send = (progress: CreateProgress): void => {
        const now = Date.now()
        // 間引くのはダウンロード量の更新だけ（段階の切り替わりは必ず送る）
        const bytesOnly = progress.received !== undefined
        if (bytesOnly && progress.step === lastStep && now - lastSent < 100) return
        lastSent = now
        lastStep = progress.step
        getWindow()?.webContents.send(IPC.eventCreateProgress, progress)
      }
      return servers.create(asCreateOptions(options), send)
    })
  )

  handle(IPC.serversStart, (id) => toResult(() => servers.start(asString(id, 'id'))))
  handle(IPC.serversStop, (id) => toResult(() => servers.stop(asString(id, 'id'))))
  handle(IPC.serversSendCommand, (id, command) =>
    toResult(() => servers.sendCommand(asString(id, 'id'), asString(command, 'command')))
  )
  handle(IPC.serversGetLogs, (id) => toResult(() => servers.logs(asString(id, 'id'))))
  handle(IPC.serversOpenPath, (id, target) =>
    toResult(async () => {
      if (
        target !== 'server' &&
        target !== 'mods' &&
        target !== 'crashReport' &&
        target !== 'backups'
      ) {
        throw new SabakanError('invalidInput', 'target')
      }
      const path = await servers.pathFor(asString(id, 'id'), target)
      const error = await shell.openPath(path)
      if (error) throw new SabakanError('unknown', error)
    })
  )
  handle(IPC.serversRemove, (id) =>
    toResult(() => servers.remove(asString(id, 'id'), (dir) => shell.trashItem(dir)))
  )
  handle(IPC.serversGetSettings, (id) => toResult(() => servers.getSettings(asString(id, 'id'))))
  handle(IPC.serversUpdateSettings, (id, patch) =>
    toResult(() => servers.updateSettings(asString(id, 'id'), asSettingsPatch(patch)))
  )

  handle(IPC.serversUpdateOptions, (id, patch) =>
    toResult(() => servers.updateOptions(asString(id, 'id'), asOptionsPatch(patch)))
  )
  handle(IPC.serversUseFreePort, (id) => toResult(() => servers.useFreePort(asString(id, 'id'))))
  handle(IPC.serversSetJava, (id, major) =>
    toResult(() => servers.setJavaMajor(asString(id, 'id'), Number(major)))
  )
  handle(IPC.serversCheckReach, (id) => toResult(() => servers.checkReach(asString(id, 'id'))))
  handle(IPC.serversCheckStart, (id) => toResult(() => servers.checkStart(asString(id, 'id'))))
  handle(IPC.serversRefreshPlayit, (id) =>
    toResult(() => servers.refreshPlayit(asString(id, 'id')))
  )

  handle(IPC.modpackOpen, () =>
    toResult(async () => {
      const [path] = await pickFiles({
        title: text().pickModpack,
        filters: [{ name: 'Modrinth Modpack', extensions: ['mrpack'] }],
        properties: ['openFile']
      })
      return path ? servers.openModpack(path) : null
    })
  )

  handle(IPC.backupsList, (id) => toResult(() => servers.listBackups(asString(id, 'id'))))
  handle(IPC.backupsCreate, (id) => toResult(() => servers.backup(asString(id, 'id'), 'manual')))
  handle(IPC.backupsRestore, (id, file) =>
    toResult(() => servers.restoreBackup(asString(id, 'id'), asString(file, 'file')))
  )
  handle(IPC.backupsDelete, (id, file) =>
    toResult(() => servers.deleteBackup(asString(id, 'id'), asString(file, 'file')))
  )

  handle(IPC.modsList, (id) => toResult(() => servers.listMods(asString(id, 'id'))))
  handle(IPC.modsSearch, (id, query, offset) =>
    toResult(() =>
      servers.searchMods(asString(id, 'id'), asString(query, 'query'), Number(offset) || 0)
    )
  )
  handle(IPC.modsInstall, (id, projectId) =>
    toResult(() => servers.installMod(asString(id, 'id'), asString(projectId, 'project')))
  )
  handle(IPC.modsInstallById, (id, modId) =>
    toResult(() => servers.installModById(asString(id, 'id'), asString(modId, 'mod')))
  )
  handle(IPC.modsSetEnabled, (id, file, enabled) =>
    toResult(() =>
      servers.setModEnabled(asString(id, 'id'), asString(file, 'file'), enabled === true)
    )
  )
  handle(IPC.modsRemove, (id, file) =>
    toResult(() =>
      servers.removeMod(asString(id, 'id'), asString(file, 'file'), (path) => shell.trashItem(path))
    )
  )
  handle(IPC.modsUpdate, (id) => toResult(() => servers.updateMods(asString(id, 'id'))))
  handle(IPC.modsAddFiles, (id) =>
    toResult(async () => {
      const paths = await pickFiles({
        title: text().pickMods,
        filters: [{ name: 'Mod (.jar)', extensions: ['jar'] }],
        properties: ['openFile', 'multiSelections']
      })
      return paths.length > 0
        ? servers.addModFiles(asString(id, 'id'), paths)
        : { added: [], skippedClientOnly: [] }
    })
  )
  handle(IPC.modsAddPaths, (id, paths, force) =>
    toResult(() => {
      if (!Array.isArray(paths)) throw new SabakanError('invalidInput', 'paths')
      return servers.addModFiles(
        asString(id, 'id'),
        paths.map((p) => asString(p, 'path')),
        force === true
      )
    })
  )
  handle(IPC.modsDisableClientOnly, (id, includeKept) =>
    toResult(() => servers.disableClientMods(asString(id, 'id'), includeKept !== false))
  )
  handle(IPC.modsZip, (id) =>
    toResult(async () => {
      const serverId = asString(id, 'id')
      const meta = servers.list().find((s) => s.meta.id === serverId)?.meta
      if (!meta) throw new SabakanError('notFound', serverId)
      const dest = await pickSavePath({
        title: text().saveModsZip,
        defaultPath: join(app.getPath('downloads'), `${fileSafe(meta.name)}-mods.zip`),
        filters: [{ name: 'zip', extensions: ['zip'] }]
      })
      if (!dest) return { count: 0, skipped: [] }
      const loader = `${LOADER_NAMES[meta.type] ?? meta.type} ${meta.loaderVersion ?? ''}`.trim()
      const readme = text()
        .zipReadme.replaceAll('{name}', meta.name)
        .replaceAll('{mc}', meta.mcVersion)
        .replaceAll('{loader}', loader)
        // メモ帳で正しく改行されるように
        .replace(/\r?\n/g, '\r\n')
      const result = await servers.zipMods(serverId, dest, {
        name: text().zipReadmeName,
        text: readme
      })
      savedFiles.add(dest)
      return result
    })
  )
  handle(IPC.modsExport, (id) =>
    toResult(async () => {
      const serverId = asString(id, 'id')
      const summary = servers.list().find((s) => s.meta.id === serverId)
      const dest = await pickSavePath({
        title: text().saveFriendPack,
        defaultPath: join(app.getPath('downloads'), `${fileSafe(summary?.meta.name ?? '')}.mrpack`),
        filters: [{ name: 'Modrinth Modpack', extensions: ['mrpack'] }]
      })
      if (!dest) return { included: 0, manual: [] }
      const result = await servers.exportFriendPack(serverId, dest)
      savedFiles.add(dest)
      return result
    })
  )
  handle(IPC.modsImportPack, (id) =>
    toResult(async () => {
      const [path] = await pickFiles({
        title: text().pickServerPack,
        filters: [{ name: 'Server pack (.zip)', extensions: ['zip'] }],
        properties: ['openFile']
      })
      if (!path) return { imported: false, mods: 0, folders: [] }
      return servers.importServerPack(asString(id, 'id'), path)
    })
  )

  handle(IPC.updateGet, () => updater.get())
  handle(IPC.updateCheck, () => updater.check())
  handle(IPC.updateDownload, () => updater.download())
  handle(IPC.updateInstall, () =>
    toResult(() => {
      // サーバーが動いているときは、止めてから更新してもらう
      if (servers.hasRunning()) throw new SabakanError('alreadyRunning')
      updater.install()
    })
  )

  handle(IPC.playersGet, (id) => toResult(() => servers.playerLists(asString(id, 'id'))))
  handle(IPC.playersChange, (id, change) =>
    toResult(() => servers.changePlayers(asString(id, 'id'), asPlayerListChange(change)))
  )
  handle(IPC.playersSetWhitelist, (id, enabled) =>
    toResult(() => servers.setWhitelist(asString(id, 'id'), enabled === true))
  )

  // メインで起きた変化を画面に知らせる
  servers.on('changed', (summary) => getWindow()?.webContents.send(IPC.eventServerChanged, summary))
  servers.on('removed', (id) => getWindow()?.webContents.send(IPC.eventServerRemoved, id))
  servers.on('log', (id, lines) => getWindow()?.webContents.send(IPC.eventServerLog, id, lines))
  updater.on('changed', (status) => getWindow()?.webContents.send(IPC.eventUpdateStatus, status))
}

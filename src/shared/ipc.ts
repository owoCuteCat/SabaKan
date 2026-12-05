import type { BackupInfo } from './backups'
import type { ReachState } from './connection'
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
} from './mods'
import type { UpdateStatus } from './updates'
import type {
  CreateProgress,
  CreateServerOptions,
  GameVersion,
  LogLine,
  PlayerListChange,
  PlayerLists,
  Result,
  ServerOptionsPatch,
  ServerSettings,
  ServerSettingsPatch,
  ServerSummary,
  ServerType,
  SystemInfo
} from './servers'
import type { AppSettings, SupportedLanguage } from './settings'

/** 画面 ⇔ メインプロセスの通信チャンネル名 */
export const IPC = {
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  appGetInfo: 'app:get-info',
  appCopyText: 'app:copy-text',
  appOpenExternal: 'app:open-external',
  appShowSavedFile: 'app:show-saved-file',
  systemGetInfo: 'system:get-info',
  versionsList: 'versions:list',
  serversList: 'servers:list',
  serversCreate: 'servers:create',
  serversStart: 'servers:start',
  serversStop: 'servers:stop',
  serversSendCommand: 'servers:send-command',
  serversGetLogs: 'servers:get-logs',
  serversOpenPath: 'servers:open-path',
  serversRemove: 'servers:remove',
  serversGetSettings: 'servers:get-settings',
  serversUpdateSettings: 'servers:update-settings',
  serversUpdateOptions: 'servers:update-options',
  serversUseFreePort: 'servers:use-free-port',
  serversSetJava: 'servers:set-java',
  serversCheckReach: 'servers:check-reach',
  serversRefreshPlayit: 'servers:refresh-playit',
  serversCheckStart: 'servers:check-start',
  modpackOpen: 'modpack:open',
  backupsList: 'backups:list',
  backupsCreate: 'backups:create',
  backupsRestore: 'backups:restore',
  backupsDelete: 'backups:delete',
  modsList: 'mods:list',
  modsSearch: 'mods:search',
  modsInstall: 'mods:install',
  modsInstallById: 'mods:install-by-id',
  modsSetEnabled: 'mods:set-enabled',
  modsRemove: 'mods:remove',
  modsUpdate: 'mods:update',
  modsAddFiles: 'mods:add-files',
  modsAddPaths: 'mods:add-paths',
  modsDisableClientOnly: 'mods:disable-client-only',
  modsExport: 'mods:export',
  modsZip: 'mods:zip',
  modsImportPack: 'mods:import-pack',
  updateGet: 'update:get',
  updateCheck: 'update:check',
  updateDownload: 'update:download',
  updateInstall: 'update:install',
  playersGet: 'players:get',
  playersChange: 'players:change',
  playersSetWhitelist: 'players:set-whitelist',
  // メイン → 画面へのお知らせ
  eventServerChanged: 'event:server-changed',
  eventServerRemoved: 'event:server-removed',
  eventServerLog: 'event:server-log',
  eventCreateProgress: 'event:create-progress',
  eventUpdateStatus: 'event:update-status'
} as const

export interface AppInfo {
  version: string
  /** OS の言語から決めた、SabaKan で使う言語 */
  systemLanguage: SupportedLanguage
}

export type Unsubscribe = () => void

/** 開けるフォルダ・ファイル */
export type OpenTarget = 'server' | 'mods' | 'crashReport' | 'backups'

/** 画面からブラウザで開けるページ（決まったものだけ） */
export type ExternalPage =
  | { kind: 'playitDownload' }
  | { kind: 'playitTunnels' }
  | { kind: 'gigafile' }
  | { kind: 'modrinth'; slug: string }

/** 画面から使える操作の一覧（window.sabakan） */
export interface SabakanApi {
  settings: {
    get(): Promise<AppSettings>
    update(patch: Partial<Omit<AppSettings, 'schemaVersion'>>): Promise<AppSettings>
  }
  app: {
    getInfo(): Promise<AppInfo>
    copyText(text: string): Promise<void>
    openExternal(page: ExternalPage): Promise<void>
    /** ドラッグ＆ドロップされたファイルの場所 */
    pathForFile(file: File): string
    /** このアプリが保存したファイルを、エクスプローラーで表示する */
    showSavedFile(path: string): Promise<void>
  }
  system: {
    getInfo(): Promise<SystemInfo>
  }
  versions: {
    list(type: ServerType): Promise<Result<GameVersion[]>>
  }
  servers: {
    list(): Promise<Result<ServerSummary[]>>
    create(options: CreateServerOptions): Promise<Result<ServerSummary>>
    start(id: string): Promise<Result<ServerSummary>>
    stop(id: string): Promise<Result<void>>
    sendCommand(id: string, command: string): Promise<Result<void>>
    getLogs(id: string): Promise<Result<LogLine[]>>
    openPath(id: string, target: OpenTarget): Promise<Result<void>>
    remove(id: string): Promise<Result<void>>
    getSettings(id: string): Promise<Result<ServerSettings>>
    updateSettings(id: string, patch: ServerSettingsPatch): Promise<Result<ServerSettings>>
    updateOptions(id: string, patch: ServerOptionsPatch): Promise<Result<ServerSummary>>
    useFreePort(id: string): Promise<Result<number>>
    setJava(id: string, major: number): Promise<Result<ServerSummary>>
    checkReach(id: string): Promise<Result<ReachState>>
    refreshPlayit(id: string): Promise<Result<void>>
    /** 起動する前のチェック（足りない前提 Mod） */
    checkStart(id: string): Promise<Result<StartCheck>>
  }
  modpack: {
    /** ファイルを選んで開く（キャンセルしたら null） */
    open(): Promise<Result<ModpackInfo | null>>
  }
  backups: {
    list(id: string): Promise<Result<BackupInfo[]>>
    create(id: string): Promise<Result<BackupInfo>>
    restore(id: string, file: string): Promise<Result<void>>
    remove(id: string, file: string): Promise<Result<void>>
  }
  mods: {
    list(id: string): Promise<Result<ModList>>
    search(id: string, query: string, offset: number): Promise<Result<ModSearchResult>>
    install(id: string, projectId: string): Promise<Result<ModInstallResult>>
    installById(id: string, modId: string): Promise<Result<ModInstallResult>>
    setEnabled(id: string, file: string, enabled: boolean): Promise<Result<void>>
    remove(id: string, file: string): Promise<Result<void>>
    update(id: string): Promise<Result<ModUpdateResult>>
    /** ファイルを選んで追加する（キャンセルしたら空） */
    addFiles(id: string): Promise<Result<ModAddResult>>
    /** force: クライアント専用でも入れる */
    addPaths(id: string, paths: string[], force?: boolean): Promise<Result<ModAddResult>>
    /** includeKept: 「使う」と決めたものも無効にする */
    disableClientOnly(id: string, includeKept?: boolean): Promise<Result<string[]>>
    exportPack(id: string): Promise<Result<ExportResult>>
    /** 有効な Mod を zip にまとめる（ギガファイル便などで送る用） */
    zip(id: string): Promise<Result<ModsZipResult>>
    importPack(id: string): Promise<Result<PackImportResult>>
  }
  update: {
    get(): Promise<UpdateStatus>
    check(): Promise<UpdateStatus>
    download(): Promise<void>
    install(): Promise<Result<void>>
  }
  players: {
    get(id: string): Promise<Result<PlayerLists>>
    change(id: string, change: PlayerListChange): Promise<Result<PlayerLists>>
    setWhitelist(id: string, enabled: boolean): Promise<Result<PlayerLists>>
  }
  events: {
    onServerChanged(listener: (summary: ServerSummary) => void): Unsubscribe
    onServerRemoved(listener: (id: string) => void): Unsubscribe
    onServerLog(listener: (id: string, lines: LogLine[]) => void): Unsubscribe
    onCreateProgress(listener: (progress: CreateProgress) => void): Unsubscribe
    onUpdateStatus(listener: (status: UpdateStatus) => void): Unsubscribe
  }
}

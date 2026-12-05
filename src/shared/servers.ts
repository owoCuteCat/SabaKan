/**
 * サーバーまわりの型と、メイン・画面の両方で使う小さな関数
 */
import type { BackupSettings } from './backups'
import type { ConnectionStatus, ShareMethod } from './connection'

export const SERVER_TYPES = ['vanilla', 'fabric', 'forge', 'neoforge'] as const
export type ServerType = (typeof SERVER_TYPES)[number]

/** いま作成できる種類（今後 Paper などを足すときは、ここに入れるまで「近日対応」と表示する） */
export const AVAILABLE_SERVER_TYPES: readonly ServerType[] = SERVER_TYPES

/** Mod ローダーを使う種類 */
export type LoaderType = Exclude<ServerType, 'vanilla'>
export function isLoaderType(type: ServerType): type is LoaderType {
  return type !== 'vanilla'
}

/**
 * サーバーの起動方法（サーバーフォルダからの相対パス）
 * - jar: java -jar <path>
 * - argfile: java @<path>（Forge 1.17 以降 / NeoForge が作る win_args.txt）
 */
export type LaunchTarget = { kind: 'jar'; path: string } | { kind: 'argfile'; path: string }
export const DEFAULT_LAUNCH: LaunchTarget = { kind: 'jar', path: 'server.jar' }

/** 各サーバーフォルダの sabakan.json の中身 */
export interface ServerMeta {
  schemaVersion: 1
  id: string
  name: string
  type: ServerType
  mcVersion: string
  /** Mod ローダーのバージョン（バニラにはない） */
  loaderVersion?: string
  /** 起動方法（ないときは server.jar） */
  launch?: LaunchTarget
  javaMajor: number
  memoryMB: { min: number; max: number }
  /** バージョンごとに必要な追加の JVM 引数（Log4j 対策など） */
  extraJvmArgs: string[]
  createdAt: string
  lastStartedAt?: string
  /** 異常終了したら自動で再起動する（ないときは true） */
  autoRestart?: boolean
  /** 自動バックアップの設定（ないときは DEFAULT_BACKUP） */
  backup?: BackupSettings
  /** 家の外の友達とつなぐ方法（ないときは off） */
  share?: ShareMethod
  /** playit.gg で作ったアドレス（例: example.joinmc.link） */
  playitAddress?: string
  /** Mod パックから作ったとき */
  modpack?: { name: string; version?: string }
  /** クライアント専用と判定されたが、本人が「使う」と決めた Mod の jar の SHA-1 */
  keepMods?: string[]
}

export type ServerState = 'stopped' | 'starting' | 'running' | 'stopping'

/** 画面に渡すサーバーの情報（設定＋今の状態） */
export interface ServerSummary {
  meta: ServerMeta
  dir: string
  state: ServerState
  /** 起動した時刻（ミリ秒） */
  startedAt?: number
  players: string[]
  maxPlayers?: number
  port: number
  /** mods フォルダの jar の数（Mod ローダーのサーバーだけ） */
  modCount?: number
  lastExit?: ExitInfo
  /** 家の外の友達とつなぐ状態 */
  connection: ConnectionStatus
  /** バックアップを取っている最中 */
  backingUp: boolean
  /** 異常終了から自動で再起動した回数（続けて落ちると止める） */
  restarts: number
  /** 自動で再起動する予定の時刻（ミリ秒） */
  restartAt?: number
  /** 起動するときに自動で無効にしたクライアント専用 Mod の名前 */
  autoDisabledMods?: string[]
}

/** いつでも変えられるサーバーの設定（動いている間も変えられる） */
export interface ServerOptionsPatch {
  autoRestart?: boolean
  backup?: BackupSettings
  share?: ShareMethod
  /** null で登録を消す */
  playitAddress?: string | null
}

export interface ExitInfo {
  code: number | null
  crashed: boolean
  /** 異常終了したときの、ログから推測した原因 */
  diagnosis?: Diagnosis[]
  /** crash-reports フォルダに保存されたレポートのファイル名 */
  crashReport?: string
}

/** 異常終了の原因の種類（画面で「どうすればいいか」を出し分ける） */
export type DiagnosisCode =
  | 'portInUse'
  | 'memoryTooLarge'
  | 'outOfMemory'
  | 'eula'
  | 'javaVersion'
  | 'modClientOnly'
  | 'modDuplicate'
  | 'modMissingDependency'
  | 'modConflict'
  | 'worldLocked'
  | 'worldLoad'
  | 'unknown'

export interface Diagnosis {
  code: DiagnosisCode
  /** 文に埋め込む値（ポート番号、Java のバージョン、Mod の ID など） */
  detail?: string
  /** 手がかりになったログの行 */
  line?: string
}

export type LogLevel = 'info' | 'warn' | 'error' | 'other'
export interface LogLine {
  text: string
  level: LogLevel
}
/** 1サーバーあたり、覚えておくログの行数 */
export const LOG_LIMIT = 1000

export interface GameVersion {
  id: string
  releaseTime: string
  /** この Minecraft バージョンに入れる Mod ローダーのバージョン */
  loaderVersion?: string
  /** Mod ローダーがまだベータ版 */
  loaderBeta?: boolean
}

export interface PlayerProfile {
  /** ハイフン付きの UUID */
  id: string
  name: string
}

export interface CreateServerOptions {
  name: string
  type: ServerType
  mcVersion: string
  memoryMB: number
  ownerName?: string
  whitelist: boolean
  eulaAccepted: boolean
  /** Mod パック（.mrpack）から作るとき、開いたパックの token（type と mcVersion はパックに合わせる） */
  modpackToken?: string
}

export type CreateStep = 'java' | 'server' | 'loader' | 'modpack' | 'configure'
export interface CreateProgress {
  step: CreateStep
  received?: number
  total?: number
}

export interface SystemInfo {
  totalMemoryMB: number
  lanAddresses: string[]
}

export type ErrorCode =
  | 'network'
  | 'checksum'
  | 'playerNotFound'
  | 'invalidInput'
  | 'eulaNotAccepted'
  | 'portInUse'
  | 'alreadyRunning'
  | 'notRunning'
  | 'notFound'
  | 'javaFailed'
  | 'installFailed'
  | 'busy'
  | 'mustStop'
  | 'notReady'
  | 'invalidPack'
  | 'noCompatibleVersion'
  | 'clientOnlyMod'
  | 'unknown'

export interface AppError {
  code: ErrorCode
  detail?: string
}

/** 失敗するかもしれない操作の結果（エラーの種類を画面に伝えるため、例外ではなく値で返す） */
export type Result<T> = { ok: true; value: T } | { ok: false; error: AppError }

export const SERVER_NAME_MAX = 32
export const MIN_MEMORY_MB = 1024
export const MEMORY_STEP_MB = 512

/**
 * PC のメモリ量から、割り当てられる範囲とおすすめ値を決める。
 * PC 自身とマイクラ本体の分を残すため、上限は「全体 − 2GB」（最大 32GB）。
 */
export function memoryLimits(totalMB: number): { min: number; max: number; recommended: number } {
  const roundDown = (mb: number): number => Math.floor(mb / MEMORY_STEP_MB) * MEMORY_STEP_MB
  const max = Math.min(32768, Math.max(MIN_MEMORY_MB, roundDown(totalMB - 2048)))
  const totalGB = totalMB / 1024
  const wanted = totalGB <= 4.5 ? 1024 : totalGB <= 8.5 ? 2048 : 4096
  return { min: MIN_MEMORY_MB, max, recommended: Math.min(wanted, max) }
}

/** Minecraft の ID として正しい形か（英数字と _ の 3〜16 文字） */
export function isValidPlayerName(name: string): boolean {
  return /^[A-Za-z0-9_]{3,16}$/.test(name)
}

/** 32 桁の UUID にハイフンを入れる */
export function formatUuid(raw: string): string {
  const hex = raw.replace(/-/g, '').toLowerCase()
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new Error(`invalid uuid: ${raw}`)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** 友達に伝えるアドレス（25565 は省略できる） */
export function formatAddress(host: string, port: number): string {
  return port === 25565 ? host : `${host}:${port}`
}

/* ---------- server.properties の設定画面 ---------- */

export interface ServerSettings {
  name: string
  memoryMB: number
  /** server.properties の全項目（ファイルに書かれている順） */
  properties: [string, string][]
  /** ワールドがすでにあるか（シード値は新しいワールドを作るときだけ効く） */
  hasWorld: boolean
}

export interface ServerSettingsPatch {
  name?: string
  memoryMB?: number
  /** 変えた項目だけ */
  properties?: Record<string, string>
}

/* ---------- ホワイトリスト / OP / BAN ---------- */

export interface ListedPlayer {
  name: string
  uuid?: string
}

export interface BanEntry {
  /** プレイヤーの BAN は name、IP の BAN は ip */
  name?: string
  uuid?: string
  ip?: string
  reason?: string
  created?: string
}

export interface PlayerLists {
  whitelistEnabled: boolean
  /** オフ（非正規版も入れる）のときは、Mojang に問い合わせずに登録する */
  onlineMode: boolean
  whitelist: ListedPlayer[]
  ops: ListedPlayer[]
  bannedPlayers: BanEntry[]
  bannedIps: BanEntry[]
}

export type PlayerListKind = 'whitelist' | 'ops' | 'bannedPlayers' | 'bannedIps'

export interface PlayerListChange {
  list: PlayerListKind
  action: 'add' | 'remove'
  /** プレイヤー名、または IP アドレス（bannedIps のとき） */
  target: string
  reason?: string
}

/** IPv4 / IPv6 アドレスとして正しい形か（大まかな確認） */
export function isValidIp(text: string): boolean {
  const v4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
  const v6 = /^[0-9a-fA-F:]{2,39}$/
  return v4.test(text) || (text.includes(':') && v6.test(text))
}

/**
 * Mod 管理（Modrinth 連携・jar の解析・Mod パック）の型
 */
import type { LoaderType, ServerType } from './servers'

/** jar の中身から読み取った、その Mod が対応しているローダー */
export type ModLoaderKind = 'fabric' | 'quilt' | 'forge' | 'neoforge'

/**
 * Mod の問題
 * - clientOnly: クライアント専用（サーバーに入れるとクラッシュすることがある）
 * - wrongLoader: このサーバーの Mod ローダー用ではない
 * - wrongVersion: この Minecraft のバージョン用ではない
 */
export type ModIssue = 'clientOnly' | 'wrongLoader' | 'wrongVersion'

export interface InstalledMod {
  /** mods フォルダの中のファイル名（無効にしたものは .disabled が付く） */
  file: string
  enabled: boolean
  size: number
  sha1: string
  /** jar の中の情報 */
  modId?: string
  name?: string
  version?: string
  loaders: ModLoaderKind[]
  /** Modrinth で見つかったときの情報 */
  modrinth?: {
    projectId: string
    versionId: string
    slug?: string
    title?: string
    iconUrl?: string
  }
  issues: ModIssue[]
  /** クライアント専用と判定されたが、本人が「使う」と決めたもの（自動では無効にしない） */
  kept?: boolean
  /** サーバーで必ず必要な前提 Mod の ID（jar に書いてあるもの） */
  depends: string[]
  /** 新しいバージョンがあるとき */
  update?: { versionId: string; versionNumber: string }
}

export interface ModList {
  mods: InstalledMod[]
  /** Modrinth に問い合わせできたか（オフラインのときは jar の情報だけ） */
  online: boolean
}

export interface ModSearchHit {
  projectId: string
  slug: string
  title: string
  description: string
  author: string
  iconUrl?: string
  downloads: number
  /** クライアント専用（サーバーには入れられない） */
  clientOnly: boolean
  /** すでに入っている */
  installed: boolean
}

export interface ModSearchResult {
  hits: ModSearchHit[]
  total: number
  offset: number
}

export const MOD_SEARCH_PAGE = 20

export interface ModInstallResult {
  /** 入れた Mod（前提 Mod を含む）の名前 */
  installed: string[]
  /** クライアント専用なので入れなかった Mod の名前 */
  skippedClientOnly: string[]
}

export interface ModUpdateResult {
  updated: string[]
  failed: string[]
}

/** 開いた Mod パック（.mrpack）の情報。token を渡すとそのパックからサーバーを作る */
export interface ModpackInfo {
  token: string
  name: string
  version?: string
  summary?: string
  type: ServerType
  mcVersion: string
  loaderVersion?: string
  /** サーバーに入れるファイルの数 */
  fileCount: number
}

export interface ExportResult {
  /** 保存した場所（キャンセルしたときは undefined） */
  file?: string
  /** Modrinth から入れられるので、パックに入れた Mod の数 */
  included: number
  /** Modrinth にないので、友達が自分で入れる必要がある Mod */
  manual: string[]
}

export interface PackImportResult {
  /** キャンセルしたときは false */
  imported: boolean
  mods: number
  folders: string[]
}

/** そのサーバーで動く jar か（jar の中のファイルから判断できるときだけ判断する） */
export function loaderMatches(
  type: LoaderType,
  mcVersion: string,
  loaders: ModLoaderKind[]
): boolean {
  if (loaders.length === 0) return true
  if (type === 'fabric') return loaders.includes('fabric') || loaders.includes('quilt')
  if (type === 'forge') return loaders.includes('forge')
  // NeoForge 1.20.1 は Forge の Mod も動く
  return loaders.includes('neoforge') || (mcVersion === '1.20.1' && loaders.includes('forge'))
}

/** jar を追加した結果 */
export interface ModAddResult {
  added: string[]
  /** クライアント専用なので入れなかったもの（path は「それでも入れる」に使う） */
  skippedClientOnly: { name: string; path: string }[]
}

/** 起動前に見つかった、足りない前提 Mod */
export interface MissingDependency {
  modId: string
  /** それを必要としている Mod の名前 */
  requiredBy: string[]
  /** mods フォルダにあるが、無効になっている（有効に戻せば直る） */
  disabled: boolean
}

export interface StartCheck {
  missing: MissingDependency[]
}

/** mods フォルダを zip にまとめた結果 */
export interface ModsZipResult {
  /** 保存した場所（キャンセルしたときはない） */
  file?: string
  count: number
  /** サーバー専用なので入れなかった Mod */
  skipped: string[]
}

/** Mod ID の別名（古い Mod は Fabric API を「fabric」と書いている） */
const MOD_ID_ALIASES: Record<string, string> = { fabric: 'fabric-api' }
export const canonicalModId = (id: string): string => MOD_ID_ALIASES[id] ?? id

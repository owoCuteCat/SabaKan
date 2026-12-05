import { existsSync, readFileSync } from 'fs'
import { mkdir, readdir, readFile, rename, writeFile } from 'fs/promises'
import { join } from 'path'
import { isBackupSettings } from '../../../shared/backups'
import { isValidShareAddress, SHARE_METHODS } from '../../../shared/connection'
import { SERVER_TYPES, type ServerMeta } from '../../../shared/servers'
import { parseProperties } from './properties'

export const META_FILE = 'sabakan.json'

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/**
 * 表示名からフォルダ名を作る。日本語などは使わず、半角英数字とハイフンだけにする
 * （日本語のパスは一部の Mod で問題が出るため）。表示名は sabakan.json に入れる。
 */
export function folderSlug(name: string): string {
  const slug = name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/, '')
  if (!slug || RESERVED.test(slug)) return 'server'
  return slug
}

/** 同じ名前のフォルダがあれば -2, -3 … を付ける */
export async function createUniqueDir(root: string, slug: string): Promise<string> {
  await mkdir(root, { recursive: true })
  for (let n = 1; n < 1000; n++) {
    const dir = join(root, n === 1 ? slug : `${slug}-${n}`)
    if (existsSync(dir)) continue
    try {
      await mkdir(dir)
      return dir
    } catch {
      // ほかの処理と同時に作られた場合は次の番号へ
    }
  }
  throw new Error(`could not create a folder for ${slug}`)
}

/** サーバーフォルダの中を指す、安全な相対パスか */
export function isSafeRelativePath(path: string): boolean {
  return (
    /^[A-Za-z0-9._+\-/]{1,200}$/.test(path) &&
    !path.startsWith('/') &&
    !path.split('/').some((part) => part === '' || part === '.' || part === '..')
  )
}

function isLaunchTarget(value: unknown): boolean {
  const t = value as { kind?: unknown; path?: unknown } | null
  return (
    typeof t === 'object' &&
    t !== null &&
    (t.kind === 'jar' || t.kind === 'argfile') &&
    typeof t.path === 'string' &&
    isSafeRelativePath(t.path)
  )
}

function isServerMeta(value: unknown): value is ServerMeta {
  const m = value as Partial<ServerMeta> | null
  return (
    typeof m === 'object' &&
    m !== null &&
    m.schemaVersion === 1 &&
    typeof m.id === 'string' &&
    typeof m.name === 'string' &&
    SERVER_TYPES.includes(m.type as ServerMeta['type']) &&
    typeof m.mcVersion === 'string' &&
    (m.loaderVersion === undefined || typeof m.loaderVersion === 'string') &&
    (m.launch === undefined || isLaunchTarget(m.launch)) &&
    typeof m.javaMajor === 'number' &&
    typeof m.memoryMB?.min === 'number' &&
    typeof m.memoryMB?.max === 'number' &&
    Array.isArray(m.extraJvmArgs) &&
    m.extraJvmArgs.every((a) => typeof a === 'string')
  )
}

/** あとから足した項目は、おかしな値なら捨てる（サーバー自体は一覧に出す） */
function dropInvalidOptions(meta: ServerMeta): ServerMeta {
  const m = { ...meta }
  if (m.autoRestart !== undefined && typeof m.autoRestart !== 'boolean') delete m.autoRestart
  if (m.backup !== undefined && !isBackupSettings(m.backup)) delete m.backup
  if (m.share !== undefined && !SHARE_METHODS.includes(m.share)) delete m.share
  if (
    m.playitAddress !== undefined &&
    (typeof m.playitAddress !== 'string' || !isValidShareAddress(m.playitAddress))
  ) {
    delete m.playitAddress
  }
  if (
    m.modpack !== undefined &&
    (typeof m.modpack?.name !== 'string' ||
      (m.modpack.version !== undefined && typeof m.modpack.version !== 'string'))
  ) {
    delete m.modpack
  }
  if (
    m.keepMods !== undefined &&
    (!Array.isArray(m.keepMods) ||
      m.keepMods.length > 500 ||
      !m.keepMods.every((h) => typeof h === 'string' && /^[0-9a-f]{40}$/.test(h)))
  ) {
    delete m.keepMods
  }
  return m
}

export async function readMeta(dir: string): Promise<ServerMeta | null> {
  try {
    const value: unknown = JSON.parse(await readFile(join(dir, META_FILE), 'utf8'))
    return isServerMeta(value) ? dropInvalidOptions(value) : null
  } catch {
    return null
  }
}

export async function writeMeta(dir: string, meta: ServerMeta): Promise<void> {
  const file = join(dir, META_FILE)
  await writeFile(`${file}.tmp`, JSON.stringify(meta, null, 2), 'utf8')
  await rename(`${file}.tmp`, file)
}

/** サーバー置き場から、SabaKan のサーバーを探す */
export async function scanServers(root: string): Promise<{ dir: string; meta: ServerMeta }[]> {
  let names: string[]
  try {
    names = await readdir(root)
  } catch {
    return []
  }
  const found: { dir: string; meta: ServerMeta }[] = []
  for (const name of names) {
    const dir = join(root, name)
    const meta = await readMeta(dir)
    if (meta) found.push({ dir, meta })
  }
  return found.sort((a, b) => a.meta.createdAt.localeCompare(b.meta.createdAt))
}

/** server.properties から、ポートと最大人数を読む（ファイルがなければ初期値） */
export function readServerProperties(dir: string): { port: number; maxPlayers?: number } {
  try {
    const props = parseProperties(readFileSync(join(dir, 'server.properties'), 'utf8'))
    const port = Number(props.get('server-port'))
    const maxPlayers = Number(props.get('max-players'))
    return {
      port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 25565,
      maxPlayers: Number.isInteger(maxPlayers) && maxPlayers > 0 ? maxPlayers : undefined
    }
  } catch {
    return { port: 25565 }
  }
}

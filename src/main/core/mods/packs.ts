/**
 * Mod パック
 * - .mrpack（Modrinth 形式）を読んで、サーバーにファイルを入れる
 * - サーバーの Mod から、友達用の .mrpack を作る
 * - サーバーパック（zip）の mods / config などを取り込む
 */
import { randomBytes } from 'crypto'
import { cp, mkdir, readdir, rm, stat, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import type { LoaderType, ServerType } from '../../../shared/servers'
import { extractZip } from '../archive'
import { SabakanError } from '../errors'
import { downloadFile } from '../http'
import { withZip, writeZip } from '../zip'
import type { MrProject, MrVersion } from './modrinth'

export interface MrpackFile {
  path: string
  hashes: { sha1?: string; sha512?: string }
  env?: { client?: string; server?: string }
  downloads: string[]
  fileSize?: number
}

export interface MrpackIndex {
  formatVersion: number
  game: string
  versionId?: string
  name: string
  summary?: string
  files: MrpackFile[]
  dependencies: Record<string, string>
}

const INDEX = 'modrinth.index.json'
/** mrpack の仕様で決められている、ダウンロードしてよい場所 */
const ALLOWED_HOSTS = ['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com']
const LOADER_KEYS: Record<LoaderType, string> = {
  fabric: 'fabric-loader',
  forge: 'forge',
  neoforge: 'neoforge'
}
/** overrides の中の1ファイルの上限 */
const OVERRIDE_MAX = 512 * 1024 * 1024

/** パックの中のパスが、サーバーフォルダの外を指していないか */
export function isSafePackPath(path: string): boolean {
  if (!path || path.length > 300 || path.includes('\\') || path.startsWith('/')) return false
  // eslint-disable-next-line no-control-regex
  if (/^[A-Za-z]:/.test(path) || /[\x00-\x1f:*?"<>|]/.test(path)) return false
  return path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
}

export function isAllowedDownload(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && ALLOWED_HOSTS.includes(u.hostname)
  } catch {
    return false
  }
}

/** dependencies から、サーバーの種類とバージョンを決める */
export function packTarget(deps: Record<string, string>): {
  type: ServerType
  mcVersion: string
  loaderVersion?: string
} {
  const mcVersion = deps['minecraft']
  if (typeof mcVersion !== 'string' || !/^[0-9A-Za-z.\-_+]{1,32}$/.test(mcVersion)) {
    throw new SabakanError('invalidPack', 'minecraft version')
  }
  if (deps['quilt-loader']) throw new SabakanError('invalidPack', 'quilt')
  for (const type of ['fabric', 'forge', 'neoforge'] as const) {
    const version = deps[LOADER_KEYS[type]]
    if (typeof version === 'string') return { type, mcVersion, loaderVersion: version }
  }
  return { type: 'vanilla', mcVersion }
}

export function parseMrpackIndex(text: string): MrpackIndex {
  let index: MrpackIndex
  try {
    index = JSON.parse(text) as MrpackIndex
  } catch {
    throw new SabakanError('invalidPack', 'index json')
  }
  if (
    index?.formatVersion !== 1 ||
    index.game !== 'minecraft' ||
    typeof index.name !== 'string' ||
    !Array.isArray(index.files) ||
    typeof index.dependencies !== 'object' ||
    index.dependencies === null
  ) {
    throw new SabakanError('invalidPack', 'index')
  }
  for (const file of index.files) {
    if (typeof file?.path !== 'string' || !isSafePackPath(file.path)) {
      throw new SabakanError('invalidPack', `path ${String(file?.path)}`)
    }
    if (!Array.isArray(file.downloads) || typeof file.hashes !== 'object' || !file.hashes) {
      throw new SabakanError('invalidPack', `file ${file.path}`)
    }
  }
  index.name = index.name.slice(0, 100)
  return index
}

/** サーバーに入れるファイル（クライアント専用のものは除く） */
export function serverFiles(index: MrpackIndex): MrpackFile[] {
  return index.files.filter((f) => f.env?.server !== 'unsupported')
}

export async function readMrpack(path: string): Promise<MrpackIndex> {
  return withZip(path, async (zip) => {
    const text = await zip.readText(INDEX, 16 * 1024 * 1024)
    if (text === null) throw new SabakanError('invalidPack', 'no index')
    return parseMrpackIndex(text)
  }).catch((error: unknown) => {
    if (error instanceof SabakanError) throw error
    throw new SabakanError('invalidPack', (error as Error).message)
  })
}

/** mrpack のファイルをサーバーフォルダに入れる（ダウンロード＋overrides の展開） */
export async function installMrpack(
  packPath: string,
  index: MrpackIndex,
  dir: string,
  onProgress: (done: number, total: number) => void
): Promise<void> {
  const files = serverFiles(index)
  let done = 0
  onProgress(0, files.length)
  for (const file of files) {
    const url = file.downloads.find(isAllowedDownload)
    if (!url) throw new SabakanError('invalidPack', `download ${file.path}`)
    if (!file.hashes.sha512 && !file.hashes.sha1) {
      throw new SabakanError('invalidPack', `hash ${file.path}`)
    }
    await downloadFile(url, join(dir, file.path), {
      sha512: file.hashes.sha512,
      sha1: file.hashes.sha512 ? undefined : file.hashes.sha1,
      size: file.fileSize
    })
    onProgress(++done, files.length)
  }

  // overrides → server-overrides の順に重ねる（後のものが優先）
  await withZip(packPath, async (zip) => {
    for (const prefix of ['overrides/', 'server-overrides/']) {
      for (const name of zip.names()) {
        if (!name.startsWith(prefix)) continue
        const rel = name.slice(prefix.length)
        if (!rel) continue
        if (!isSafePackPath(rel)) throw new SabakanError('invalidPack', `override ${rel}`)
        const data = await zip.read(name, OVERRIDE_MAX)
        if (!data) continue
        const dest = join(dir, ...rel.split('/'))
        await mkdir(dirname(dest), { recursive: true })
        await writeFile(dest, data)
      }
    }
  })
}

/** Modrinth の client_side から、mrpack の env.client を決める */
function clientEnv(project?: MrProject): string {
  if (!project) return 'required'
  if (project.client_side === 'optional') return 'optional'
  return 'required'
}

/** 友達用の .mrpack の中身を作る（サーバー専用の Mod は入れない） */
export function buildFriendPack(options: {
  name: string
  mcVersion: string
  type: LoaderType
  loaderVersion?: string
  mods: { version: MrVersion; project?: MrProject; sha1: string; size: number }[]
}): Buffer {
  const files: MrpackFile[] = []
  for (const { version, project, sha1, size } of options.mods) {
    if (project?.client_side === 'unsupported') continue
    const file = version.files.find((f) => f.hashes.sha1 === sha1)
    if (!file || !isAllowedDownload(file.url)) continue
    files.push({
      path: `mods/${file.filename.replace(/[\\/]/g, '_')}`,
      hashes: { sha1, sha512: file.hashes.sha512 },
      env: { client: clientEnv(project), server: 'required' },
      downloads: [file.url],
      fileSize: file.size || size
    })
  }
  const index: MrpackIndex = {
    formatVersion: 1,
    game: 'minecraft',
    versionId: '1.0.0',
    name: options.name,
    summary: 'Made with SabaKan',
    files,
    dependencies: {
      minecraft: options.mcVersion,
      ...(options.loaderVersion ? { [LOADER_KEYS[options.type]]: options.loaderVersion } : {})
    }
  }
  return writeZip([{ name: INDEX, data: JSON.stringify(index, null, 2) }])
}

/** サーバーパックから取り込まないフォルダ（ワールドや、SabaKan が作るもの） */
const SKIP_DIRS = new Set([
  'world',
  'libraries',
  'logs',
  'crash-reports',
  'backups',
  'versions',
  'cache',
  '.fabric',
  'debug',
  'runtime',
  'jre',
  'java'
])

/**
 * サーバーパック（zip）の mods / config などのフォルダをサーバーにコピーする。
 * 起動用の jar やスクリプトなど、いちばん上のファイルは使わない（SabaKan が起動する）。
 */
export async function importServerPack(
  zipPath: string,
  dir: string
): Promise<{ mods: number; folders: string[] }> {
  const temp = join(dir, `.sabakan-import-${randomBytes(4).toString('hex')}`)
  try {
    await extractZip(zipPath, temp)
    // zip の中が1つのフォルダに入っているときは、その中を見る
    let root = temp
    for (let depth = 0; depth < 2; depth++) {
      const entries = await readdir(root, { withFileTypes: true })
      const dirs = entries.filter((e) => e.isDirectory())
      if (entries.length === 1 && dirs.length === 1 && dirs[0].name !== 'mods') {
        root = join(root, dirs[0].name)
      } else break
    }
    const entries = await readdir(root, { withFileTypes: true })
    if (entries.some((e) => e.name === INDEX)) throw new SabakanError('invalidPack', 'mrpack')
    const folders = entries
      .filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name.toLowerCase()))
      .map((e) => e.name)
    if (folders.length === 0) throw new SabakanError('invalidPack', 'no folders')
    for (const folder of folders) {
      await cp(join(root, folder), join(dir, folder), { recursive: true, force: true })
    }
    let mods = 0
    try {
      const modsDir = join(root, 'mods')
      if ((await stat(modsDir)).isDirectory()) {
        mods = (await readdir(modsDir)).filter((f) => f.toLowerCase().endsWith('.jar')).length
      }
    } catch {
      // mods フォルダがないパック
    }
    return { mods, folders }
  } catch (error) {
    if (error instanceof SabakanError) throw error
    throw new SabakanError('invalidPack', (error as Error).message)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

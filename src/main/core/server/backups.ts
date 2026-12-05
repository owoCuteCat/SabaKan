/**
 * ワールドのバックアップ（zip）を作る・一覧にする・戻す。
 * zip は Windows に最初から入っている tar.exe で作る（大きなワールドでもメモリを使わない）。
 */
import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { mkdir, readdir, rename, rm, stat } from 'fs/promises'
import { join } from 'path'
import { promisify } from 'util'
import type { BackupInfo, BackupKind } from '../../../shared/backups'
import { SabakanError } from '../errors'
import { PLAYER_FILES } from './players'
import { readPropertiesFile } from './server-settings'

const execFileAsync = promisify(execFile)

export const BACKUP_DIR = 'backups'
const NAME =
  /^backup-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(?:-(\d+))?-(manual|auto|stop|restore)\.zip$/

/** ワールドと一緒に保存する設定ファイル */
const EXTRA_FILES = ['server.properties', ...Object.values(PLAYER_FILES)]

function tarExe(): string {
  return join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'tar.exe')
}

const pad = (n: number): string => String(n).padStart(2, '0')

export function backupFileName(date: Date, kind: BackupKind, suffix = 0): string {
  const stamp =
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_` +
    `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`
  return `backup-${stamp}${suffix > 0 ? `-${suffix}` : ''}-${kind}.zip`
}

export function parseBackupName(name: string): { kind: BackupKind; createdAt: string } | null {
  const m = NAME.exec(name)
  if (!m) return null
  const [, y, mo, d, h, mi, s] = m.map(Number)
  const date = new Date(y, mo - 1, d, h, mi, s)
  if (Number.isNaN(date.getTime())) return null
  return { kind: m[8] as BackupKind, createdAt: date.toISOString() }
}

/** server.properties の level-name（ワールドのフォルダ名）。危ない名前なら使わない */
export async function levelNameOf(dir: string): Promise<string | null> {
  const props = await readPropertiesFile(dir)
  const name = (props.get('level-name') || 'world').trim()
  if (!name || name === '.' || name === '..' || /[\\/:*?"<>|]/.test(name)) return null
  return name
}

/** 新しい順 */
export async function listBackups(dir: string): Promise<BackupInfo[]> {
  const folder = join(dir, BACKUP_DIR)
  let names: string[]
  try {
    names = await readdir(folder)
  } catch {
    return []
  }
  const list: BackupInfo[] = []
  for (const file of names) {
    const parsed = parseBackupName(file)
    if (!parsed) continue
    try {
      const { size } = await stat(join(folder, file))
      list.push({ file, size, ...parsed })
    } catch {
      // 消された直後など
    }
  }
  return list.sort((a, b) => b.file.localeCompare(a.file))
}

/** バックアップを作る（サーバーが動いているときは、呼ぶ前に保存を止めておく） */
export async function createBackup(
  dir: string,
  kind: BackupKind,
  now = new Date()
): Promise<BackupInfo> {
  const folder = join(dir, BACKUP_DIR)
  await mkdir(folder, { recursive: true })
  const level = await levelNameOf(dir)
  const entries = [...(level ? [level] : []), ...EXTRA_FILES].filter((f) =>
    existsSync(join(dir, f))
  )
  if (entries.length === 0) throw new SabakanError('notFound', 'nothing to back up')

  let file = backupFileName(now, kind)
  for (let n = 2; existsSync(join(folder, file)); n++) file = backupFileName(now, kind, n)
  const part = join(folder, `${file}.part`)
  try {
    await execFileAsync(
      tarExe(),
      // session.lock は動いているサーバーが開いたままなので入れない
      ['--format', 'zip', '--exclude', 'session.lock', '-c', '-f', part, '-C', dir, ...entries],
      { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }
    )
    await rename(part, join(folder, file))
  } catch (error) {
    await rm(part, { force: true })
    throw new SabakanError('unknown', `backup failed: ${(error as Error).message}`)
  }
  const { size } = await stat(join(folder, file))
  return { file, kind, size, createdAt: now.toISOString() }
}

/** 自動で取ったものを、新しいものから keep 個だけ残す（手動のものは残す） */
export async function pruneBackups(dir: string, keep: number): Promise<void> {
  const autos = (await listBackups(dir)).filter((b) => b.kind !== 'manual')
  for (const old of autos.slice(keep)) {
    await rm(join(dir, BACKUP_DIR, old.file), { force: true })
  }
  // 途中で止まったときの作りかけを消す
  const names = await readdir(join(dir, BACKUP_DIR)).catch(() => [] as string[])
  for (const name of names) {
    if (name.endsWith('.zip.part')) await rm(join(dir, BACKUP_DIR, name), { force: true })
  }
}

function assertBackupName(file: string): void {
  if (!parseBackupName(file)) throw new SabakanError('invalidInput', 'backup')
}

export async function deleteBackup(dir: string, file: string): Promise<void> {
  assertBackupName(file)
  await rm(join(dir, BACKUP_DIR, file), { force: true })
}

/** バックアップを戻す（サーバーは止めておく）。今のワールドは消えるので、先に restore で取っておく */
export async function restoreBackup(dir: string, file: string): Promise<void> {
  assertBackupName(file)
  const zip = join(dir, BACKUP_DIR, file)
  if (!existsSync(zip)) throw new SabakanError('notFound', file)

  const { stdout } = await execFileAsync(tarExe(), ['-tf', zip], {
    windowsHide: true,
    maxBuffer: 256 * 1024 * 1024
  })
  const tops = new Set(
    stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => line.split('/')[0])
  )
  // 入っているものだけ置きかえる（ワールドを消してから展開しないと、新しいチャンクが残る）
  for (const top of tops) {
    if (!top || top === '.' || top === '..' || top === BACKUP_DIR || /[\\:]/.test(top)) {
      throw new SabakanError('invalidPack', top)
    }
  }
  for (const top of tops) await rm(join(dir, top), { recursive: true, force: true })
  await execFileAsync(tarExe(), ['-xf', zip, '-C', dir], { windowsHide: true })
}

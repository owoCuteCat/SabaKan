import { execFile } from 'child_process'
import { mkdir, rename, rm } from 'fs/promises'
import { join } from 'path'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

/** Windows 10 / 11 に最初から入っている tar.exe */
export function tarExe(): string {
  return join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'tar.exe')
}

/**
 * zip を展開する（".." を含む危ないパスは tar.exe が自動で拒否する）。
 */
export async function extractZip(zipPath: string, destDir: string): Promise<void> {
  await mkdir(destDir, { recursive: true })
  await execFileAsync(tarExe(), ['-xf', zipPath, '-C', destDir], { windowsHide: true })
}

/**
 * cwd の中の entries（ファイルやフォルダ）を zip にまとめて dest に保存する。
 * 途中で失敗しても、中途半端な zip が残らないようにする
 */
export async function createZip(dest: string, cwd: string, entries: string[]): Promise<void> {
  const part = `${dest}.part`
  try {
    await execFileAsync(tarExe(), ['--format', 'zip', '-c', '-f', part, '-C', cwd, ...entries], {
      windowsHide: true
    })
    await rename(part, dest)
  } catch (error) {
    await rm(part, { force: true })
    throw error
  }
}

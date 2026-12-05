/**
 * playit.gg の案内。
 * playit.gg の利用規約（再配布・エージェントの自動操作の禁止）に合わせて、
 * SabaKan は公式ページを開くことと、公式アプリが動いているかを見ることだけをする。
 */
import { execFile } from 'child_process'
import { join } from 'path'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

/** 公式のダウンロードページと、トンネルの管理ページ */
export const PLAYIT_URLS = {
  download: 'https://playit.gg/download',
  tunnels: 'https://playit.gg/account/tunnels'
} as const

/** playit.gg の公式アプリ（playit.exe / playitd.exe など）が動いているか */
export async function isPlayitRunning(): Promise<boolean> {
  const tasklist = join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'tasklist.exe')
  try {
    const { stdout } = await execFileAsync(
      tasklist,
      ['/FI', 'IMAGENAME eq playit*', '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 5000 }
    )
    return /^"playit/im.test(stdout)
  } catch {
    return false
  }
}

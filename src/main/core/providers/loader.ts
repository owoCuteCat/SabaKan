/**
 * Mod ローダー（Fabric / Forge / NeoForge）に共通の部品
 */
import { spawn } from 'child_process'
import type { GameVersion, LaunchTarget } from '../../../shared/servers'
import { SabakanError } from '../errors'
import { fetchText } from '../http'
import { killProcessTree } from '../process'

export interface InstallerFile {
  url: string
  sha256: string
  /** サーバーフォルダに置くときの名前（インストール後に消す） */
  fileName: string
}

/** あるバージョンの Mod ローダーを入れるための手順 */
export interface LoaderPlan {
  loaderVersion: string
  installer: InstallerFile
  /** インストーラーを動かす前に、バニラの server.jar を置いておく必要があるか（Fabric） */
  needsVanillaServerJar: boolean
  /** java -jar <インストーラー> のあとに付ける引数（サーバーフォルダで実行する） */
  installArgs: string[]
  /** インストール後のフォルダから、起動方法を見つける */
  findLaunchTarget(dir: string): LaunchTarget | null
  /**
   * バニラ用の Log4j 対策（設定ファイルの差し替え）を使うか。
   * Forge / NeoForge は自前のログ設定を持っているので使わない。
   */
  useVanillaLog4jConfig: boolean
}

export interface LoaderProvider {
  /** 対応する Minecraft バージョン（新しい順）と、それぞれに入れるローダーのバージョン */
  listVersions(): Promise<GameVersion[]>
  /** wanted を渡すと、そのバージョンのローダーを入れる（Mod パックの取り込み用） */
  plan(mcVersion: string, wanted?: string): Promise<LoaderPlan>
}

/** URL に入れても安全なバージョン文字列か */
export function assertSafeVersion(version: string): string {
  if (!/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/.test(version)) {
    throw new SabakanError('invalidInput', `version ${version}`)
  }
  return version
}

/** Maven に置かれている .sha256 ファイルから、ハッシュを読む */
export async function fetchSha256(url: string): Promise<string> {
  const hash = (await fetchText(`${url}.sha256`)).trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new SabakanError('checksum', `no sha256 for ${url}`)
  return hash
}

/**
 * 一定時間だけ結果を覚えておく（バージョン一覧を何度も取りに行かないように）。
 * 失敗したときは覚えない。
 */
export function cached<T>(load: () => Promise<T>, ttlMs = 60 * 60 * 1000): () => Promise<T> {
  let value: Promise<T> | undefined
  let loadedAt = 0
  return () => {
    if (!value || Date.now() - loadedAt > ttlMs) {
      loadedAt = Date.now()
      value = load().catch((error) => {
        value = undefined
        throw error
      })
    }
    return value
  }
}

/** インストーラーの出力から、失敗の手がかりになりそうな行を選ぶ */
export function pickErrorLine(lines: string[]): string | undefined {
  const hint = [...lines].reverse().find((l) => /error|exception|failed|could not/i.test(l))
  return (hint ?? lines[lines.length - 1])?.slice(0, 300)
}

/** インストーラーを動かす時間の上限（大きなライブラリのダウンロードを含む） */
const INSTALL_TIMEOUT_MS = 20 * 60 * 1000

/** java -jar <インストーラー> を実行し、終わるまで待つ */
export function runInstaller(options: {
  javaExe: string
  jar: string
  args: string[]
  cwd: string
  onLine?(line: string): void
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      options.javaExe,
      ['-Djava.awt.headless=true', '-Dfile.encoding=UTF-8', '-jar', options.jar, ...options.args],
      { cwd: options.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    const tail: string[] = []
    let timedOut = false
    const onData = (chunk: Buffer): void => {
      for (const raw of chunk.toString('utf8').split(/\r?\n/)) {
        const line = raw.trim()
        if (!line) continue
        tail.push(line)
        if (tail.length > 50) tail.shift()
        options.onLine?.(line)
      }
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    const timer = setTimeout(() => {
      timedOut = true
      killProcessTree(child.pid)
    }, INSTALL_TIMEOUT_MS)

    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new SabakanError('installFailed', error.message))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0 && !timedOut) resolve()
      else
        reject(
          new SabakanError(
            'installFailed',
            timedOut ? 'timeout' : (pickErrorLine(tail) ?? `exit code ${code}`)
          )
        )
    })
  })
}

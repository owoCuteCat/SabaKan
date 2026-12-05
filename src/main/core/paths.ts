import { homedir } from 'os'
import { join } from 'path'

/** 半角英数字と記号だけのパスか（日本語などを含むパスは、一部の Mod で問題が出る） */
export function isAsciiPath(path: string): boolean {
  return /^[\x20-\x7e]*$/.test(path)
}

/**
 * サーバーを置く場所。
 * ユーザー名に日本語が含まれる場合は C:\SabaKan\servers を使う。
 * 開発・テスト用に環境変数 SABAKAN_SERVERS_DIR で変えられる。
 */
export function defaultServersRoot(home: string): string {
  return isAsciiPath(home) ? join(home, 'SabaKan', 'servers') : 'C:\\SabaKan\\servers'
}

export function serversRoot(): string {
  return process.env['SABAKAN_SERVERS_DIR'] || defaultServersRoot(homedir())
}

/** %LOCALAPPDATA%\SabaKan（Java とダウンロードのキャッシュ） */
export function localDataDir(): string {
  const base = process.env['LOCALAPPDATA'] || join(homedir(), 'AppData', 'Local')
  return join(base, 'SabaKan')
}

export function runtimesDir(): string {
  return join(localDataDir(), 'runtimes')
}

export function cacheDir(): string {
  return join(localDataDir(), 'cache')
}

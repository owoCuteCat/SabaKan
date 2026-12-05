import type { IpcMainInvokeEvent } from 'electron'
import { is } from '@electron-toolkit/utils'

/** そのURLが SabaKan 自身の画面かどうか */
export function isAppUrl(url: string): boolean {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (is.dev && devUrl) return url.startsWith(devUrl)
  return url.startsWith('file://')
}

/** 外部ブラウザで開いてよいURLか（https のみ） */
export function isSafeExternalUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}

/** IPC の呼び出し元が SabaKan の画面であることを確かめる */
export function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const url = event.senderFrame?.url
  if (!url || !isAppUrl(url)) {
    throw new Error(`Blocked IPC from untrusted sender: ${url ?? 'unknown'}`)
  }
}

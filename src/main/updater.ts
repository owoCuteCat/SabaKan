/**
 * アプリの自動アップデート（GitHub Releases から electron-updater で取得する）。
 * 勝手にはダウンロードしない。新しいバージョンがあれば知らせ、ボタンで更新する。
 * release ワークフローで作ったインストーラーにだけ app-update.yml が入るので、
 * 開発中や、手元でビルドしたものでは「対応していない」になる。
 */
import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import { EventEmitter } from 'events'
import { existsSync } from 'fs'
import { join } from 'path'
import type { UpdateStatus } from '../shared/updates'

export class Updater extends EventEmitter<{ changed: [UpdateStatus] }> {
  private status: UpdateStatus
  readonly supported: boolean

  constructor() {
    super()
    this.supported = app.isPackaged && existsSync(join(process.resourcesPath, 'app-update.yml'))
    this.status = { phase: this.supported ? 'idle' : 'unsupported' }
    if (!this.supported) return

    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.on('checking-for-update', () => this.set({ phase: 'checking' }))
    autoUpdater.on('update-available', (info) =>
      this.set({ phase: 'available', version: info.version })
    )
    autoUpdater.on('update-not-available', () => this.set({ phase: 'none' }))
    autoUpdater.on('download-progress', (p) =>
      this.set({ ...this.status, phase: 'downloading', percent: Math.round(p.percent) })
    )
    autoUpdater.on('update-downloaded', (info) =>
      this.set({ phase: 'ready', version: info.version })
    )
    autoUpdater.on('error', (error) =>
      this.set({ ...this.status, phase: 'error', error: error.message.slice(0, 300) })
    )
  }

  get(): UpdateStatus {
    return this.status
  }

  private set(status: UpdateStatus): void {
    this.status = status
    this.emit('changed', status)
  }

  async check(): Promise<UpdateStatus> {
    if (!this.supported) return this.status
    if (this.status.phase === 'downloading' || this.status.phase === 'ready') return this.status
    await autoUpdater.checkForUpdates().catch(() => undefined)
    return this.status
  }

  async download(): Promise<void> {
    if (this.status.phase !== 'available' && this.status.phase !== 'error') return
    if (!this.status.version) return
    this.set({ ...this.status, phase: 'downloading', percent: 0 })
    await autoUpdater.downloadUpdate().catch(() => undefined)
  }

  /** 再起動して更新する（サーバーは呼ぶ前に止めておく） */
  install(): void {
    if (this.status.phase !== 'ready') return
    autoUpdater.quitAndInstall(true, true)
  }
}

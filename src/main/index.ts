import { app, BrowserWindow, dialog, nativeTheme, powerSaveBlocker } from 'electron'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { resolveLanguage } from '../shared/settings'
import { configureHttp } from './core/http'
import { JavaManager } from './core/java/java-manager'
import { ModManager } from './core/mods/mod-manager'
import { FabricProvider } from './core/providers/fabric'
import { ForgeProvider } from './core/providers/forge'
import { NeoForgeProvider } from './core/providers/neoforge'
import { VanillaProvider } from './core/providers/vanilla'
import { ServerManager } from './core/server/server-manager'
import { registerIpcHandlers } from './ipc'
import { detectSystemLanguage, MAIN_TEXT } from './locale'
import { SettingsStore } from './settings-store'
import { Updater } from './updater'
import { createMainWindow } from './window'

// SabaKan は1つだけ起動できる（2つ目を開こうとしたら、今のウィンドウを前に出す）
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let mainWindow: BrowserWindow | null = null
  let quitting = false

  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  void app.whenReady().then(async () => {
    electronApp.setAppUserModelId('com.sabakan.app')
    configureHttp({ userAgent: `SabaKan/${app.getVersion()}` })

    // 開発中は F12 で DevTools、本番では Ctrl+R での再読み込みを無効にする
    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    const settings = new SettingsStore()
    nativeTheme.themeSource = settings.get().theme

    const vanilla = new VanillaProvider()
    const servers = new ServerManager(
      new JavaManager(),
      vanilla,
      {
        fabric: new FabricProvider(vanilla),
        forge: new ForgeProvider(vanilla),
        neoforge: new NeoForgeProvider(vanilla)
      },
      new ModManager()
    )
    await servers.refresh()
    const updater = new Updater()
    registerIpcHandlers({ settings, servers, updater, getWindow: () => mainWindow })

    // サーバーが動いている間は PC をスリープさせない
    let blockerId: number | null = null
    servers.on('changed', () => {
      const running = servers.hasRunning()
      if (running && blockerId === null) {
        blockerId = powerSaveBlocker.start('prevent-app-suspension')
      } else if (!running && blockerId !== null) {
        powerSaveBlocker.stop(blockerId)
        blockerId = null
      }
    })

    mainWindow = createMainWindow()

    // 起動してしばらくしたら、新しいバージョンがないか確かめる（ダウンロードはボタンで）
    if (updater.supported) setTimeout(() => void updater.check(), 10_000)

    // 閉じるときにサーバーが動いていたら、確認してから安全に止める
    mainWindow.on('close', (event) => {
      if (quitting || !servers.hasRunning()) return
      event.preventDefault()
      const win = mainWindow!
      const text = MAIN_TEXT[resolveLanguage(settings.get().language, detectSystemLanguage())]
      void dialog
        .showMessageBox(win, {
          type: 'question',
          title: text.quitTitle,
          message: text.quitMessage,
          detail: text.quitDetail,
          buttons: [text.quitStop, text.quitCancel],
          defaultId: 0,
          cancelId: 1,
          noLink: true
        })
        .then(async ({ response }) => {
          if (response !== 0) return
          await servers.stopAll()
          quitting = true
          app.quit()
        })
    })

    mainWindow.on('closed', () => {
      mainWindow = null
    })
  })

  app.on('window-all-closed', () => {
    app.quit()
  })
}

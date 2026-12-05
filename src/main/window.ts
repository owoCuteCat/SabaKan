import { join } from 'path'
import { BrowserWindow, nativeTheme, shell } from 'electron'
import { is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { isAppUrl, isSafeExternalUrl } from './security'

/** 画面上部のドラッグできる帯の高さ（renderer 側の h-10 と合わせる） */
const TITLE_BAR_HEIGHT = 40

/** タイトルバーの色（renderer の --background / --foreground と合わせる） */
const TITLE_BAR_COLORS = {
  light: { color: '#F6F7F9', symbolColor: '#1A1E23' },
  dark: { color: '#111418', symbolColor: '#E7EAEE' }
} as const

function currentTitleBarColors(): { color: string; symbolColor: string } {
  return nativeTheme.shouldUseDarkColors ? TITLE_BAR_COLORS.dark : TITLE_BAR_COLORS.light
}

export function createMainWindow(): BrowserWindow {
  const colors = currentTitleBarColors()

  const win = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 880,
    minHeight: 600,
    show: false,
    title: 'SabaKan',
    icon,
    backgroundColor: colors.color,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...colors, height: TITLE_BAR_HEIGHT },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })

  // テーマが変わったらタイトルバーの色も合わせる
  const onThemeUpdated = (): void => {
    const next = currentTitleBarColors()
    win.setTitleBarOverlay({ ...next, height: TITLE_BAR_HEIGHT })
    win.setBackgroundColor(next.color)
  }
  nativeTheme.on('updated', onThemeUpdated)
  win.on('closed', () => nativeTheme.off('updated', onThemeUpdated))

  win.once('ready-to-show', () => win.show())

  // リンクは外部ブラウザで開く（https だけ）。アプリ内で新しいウィンドウは開かない
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // アプリの画面以外へは移動させない
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault()
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

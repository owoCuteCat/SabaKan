import { app } from 'electron'
import { toSupportedLanguage, type SupportedLanguage } from '../shared/settings'

export function detectSystemLanguage(): SupportedLanguage {
  const candidates = [...app.getPreferredSystemLanguages(), app.getLocale()]
  for (const locale of candidates) {
    const lang = toSupportedLanguage(locale)
    if (lang) return lang
  }
  return 'en'
}

/** メインプロセスが出すダイアログの文言 */
export const MAIN_TEXT = {
  ja: {
    quitTitle: 'サーバーが動いています',
    quitMessage: 'サーバーを安全に停止してから終了しますか？',
    quitDetail: 'ワールドを保存してから止めます。少し時間がかかることがあります。',
    quitStop: '停止して終了',
    quitCancel: 'キャンセル',
    pickModpack: 'Mod パック（.mrpack）を選ぶ',
    pickMods: '追加する Mod（.jar）を選ぶ',
    pickServerPack: 'サーバーパック（.zip）を選ぶ',
    saveFriendPack: '友達用の Mod パックを保存',
    saveModsZip: 'Mod をまとめた zip を保存',
    zipReadmeName: 'はじめに読んでください.txt',
    zipReadme: [
      'サーバー「{name}」で使っている Mod です。',
      '',
      'サーバー: Minecraft {mc} / {loader}',
      '',
      '入れ方',
      '1. Minecraft のランチャーで、サーバーと同じバージョンの {loader} を入れます。',
      '2. この zip の「mods」フォルダの中の jar を、自分の Minecraft の mods フォルダに入れます。',
      '   公式ランチャー: %APPDATA%\\.minecraft\\mods',
      '   CurseForge アプリや Prism Launcher: 起動構成（プロファイル）のフォルダの中の mods',
      '3. 同じ Mod の別のバージョンが入っていたら、古いほうを消してください。',
      '',
      '※ Mod によっては、作者が再配布を禁止しています。友達の間だけで使ってください。',
      '',
      'SabaKan で作成しました。'
    ].join('\n')
  },
  en: {
    quitTitle: 'A server is running',
    quitMessage: 'Stop the server safely and quit?',
    quitDetail: 'The world is saved before stopping. This can take a moment.',
    quitStop: 'Stop and quit',
    quitCancel: 'Cancel',
    pickModpack: 'Choose a modpack (.mrpack)',
    pickMods: 'Choose mods to add (.jar)',
    pickServerPack: 'Choose a server pack (.zip)',
    saveFriendPack: 'Save the modpack for friends',
    saveModsZip: 'Save the mods as a zip',
    zipReadmeName: 'README.txt',
    zipReadme: [
      'These are the mods used on the server "{name}".',
      '',
      'Server: Minecraft {mc} / {loader}',
      '',
      'How to install',
      '1. In your Minecraft launcher, install {loader} for the same Minecraft version.',
      '2. Put the jar files from the "mods" folder of this zip into your own mods folder.',
      '   Official launcher: %APPDATA%\\.minecraft\\mods',
      '   CurseForge app or Prism Launcher: the mods folder inside your profile (instance) folder',
      '3. If you already have another version of the same mod, remove the old one.',
      '',
      'Note: some mod authors do not allow redistribution. Share this only with your friends.',
      '',
      'Made with SabaKan.'
    ].join('\n')
  }
} as const

import { useEffect } from 'react'
import i18n from '@renderer/i18n'
import { resolveLanguage } from '@shared/settings'
import { useSettingsStore } from '@renderer/stores/settings'

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

/**
 * ダークモードの切り替え。
 * テーマ設定はメインプロセスの nativeTheme に反映されるので、
 * 画面側は prefers-color-scheme に従うだけでよい（OS の切り替えにも自動で追従する）。
 */
export function applyColorScheme(): void {
  document.documentElement.classList.toggle('dark', darkQuery.matches)
}

export function useAppearance(): void {
  const settings = useSettingsStore((s) => s.settings)
  const appInfo = useSettingsStore((s) => s.appInfo)

  useEffect(() => {
    applyColorScheme()
    darkQuery.addEventListener('change', applyColorScheme)
    return () => darkQuery.removeEventListener('change', applyColorScheme)
  }, [])

  useEffect(() => {
    if (!settings || !appInfo) return
    const lang = resolveLanguage(settings.language, appInfo.systemLanguage)
    void i18n.changeLanguage(lang)
    document.documentElement.lang = lang
  }, [settings, appInfo])
}

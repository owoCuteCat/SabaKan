/**
 * アプリ全体の設定（%APPDATA%\SabaKan\settings.json に保存）
 * メインプロセスと画面の両方から使う。
 */

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const
export type ThemePreference = (typeof THEME_PREFERENCES)[number]

export const LANGUAGE_PREFERENCES = ['system', 'ja', 'en'] as const
export type LanguagePreference = (typeof LANGUAGE_PREFERENCES)[number]

export const SUPPORTED_LANGUAGES = ['ja', 'en'] as const
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number]

export interface AppSettings {
  schemaVersion: 1
  theme: ThemePreference
  language: LanguagePreference
}

export const DEFAULT_SETTINGS: AppSettings = {
  schemaVersion: 1,
  theme: 'system',
  language: 'system'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pick<T extends string>(allowed: readonly T[], value: unknown): T | undefined {
  return allowed.includes(value as T) ? (value as T) : undefined
}

/**
 * 今の設定に変更（patch）を当てる。
 * 正しくない値や知らない項目は無視するので、壊れた入力が来ても設定は壊れない。
 */
export function applySettingsPatch(current: AppSettings, patch: unknown): AppSettings {
  if (!isRecord(patch)) return current
  return {
    schemaVersion: 1,
    theme: pick(THEME_PREFERENCES, patch.theme) ?? current.theme,
    language: pick(LANGUAGE_PREFERENCES, patch.language) ?? current.language
  }
}

/** ファイルから読んだ値（中身が何でも）を、正しい設定に整える */
export function normalizeSettings(raw: unknown): AppSettings {
  return applySettingsPatch(DEFAULT_SETTINGS, raw)
}

/** "ja-JP" のような OS の言語コードを、SabaKan が対応している言語に変える */
export function toSupportedLanguage(locale: string | undefined): SupportedLanguage | undefined {
  const lower = locale?.toLowerCase() ?? ''
  return SUPPORTED_LANGUAGES.find((lang) => lower === lang || lower.startsWith(`${lang}-`))
}

/** 設定の「自動」を、実際に使う言語に決める */
export function resolveLanguage(
  preference: LanguagePreference,
  systemLanguage: SupportedLanguage
): SupportedLanguage {
  return preference === 'system' ? systemLanguage : preference
}

import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import ja from './locales/ja.json'
import en from './locales/en.json'

export const resources = {
  ja: { translation: ja },
  en: { translation: en }
} as const

void i18n.use(initReactI18next).init({
  resources,
  // 設定を読み込むまでの仮の言語。読み込み後に App で切り替える
  lng: navigator.language.toLowerCase().startsWith('ja') ? 'ja' : 'en',
  fallbackLng: 'en',
  interpolation: {
    // React が自動でエスケープするので不要
    escapeValue: false
  }
})

export default i18n

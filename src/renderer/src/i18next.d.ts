import 'i18next'
import type ja from './locales/ja.json'

// t('home.title') のようなキーの打ち間違いを、型チェックで見つけられるようにする
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation'
    resources: {
      translation: typeof ja
    }
  }
}

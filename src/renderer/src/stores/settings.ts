import { create } from 'zustand'
import type { AppInfo } from '@shared/ipc'
import type { AppSettings } from '@shared/settings'

interface SettingsState {
  settings: AppSettings | null
  appInfo: AppInfo | null
  load(): Promise<void>
  update(patch: Partial<Omit<AppSettings, 'schemaVersion'>>): Promise<void>
}

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: null,
  appInfo: null,

  async load() {
    const [settings, appInfo] = await Promise.all([
      window.sabakan.settings.get(),
      window.sabakan.app.getInfo()
    ])
    set({ settings, appInfo })
  },

  async update(patch) {
    // 保存した結果（メインプロセスで正しい値に整えたもの）を使う
    const settings = await window.sabakan.settings.update(patch)
    set({ settings })
  }
}))

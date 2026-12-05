import { create } from 'zustand'
import type { UpdateStatus } from '@shared/updates'

interface UpdateState {
  status: UpdateStatus
  init(): Promise<void>
}

/** アプリの自動アップデートの状態（メインからのお知らせで更新する） */
export const useUpdateStore = create<UpdateState>((set) => ({
  status: { phase: 'unsupported' },

  async init() {
    window.sabakan.events.onUpdateStatus((status) => set({ status }))
    set({ status: await window.sabakan.update.get() })
  }
}))

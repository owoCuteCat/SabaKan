import { create } from 'zustand'

/** 今表示している画面 */
export type View = 'home' | 'create' | 'settings' | 'server'

interface NavigationState {
  view: View
  /** view が 'server' のときに表示しているサーバー */
  serverId?: string
  go(view: Exclude<View, 'server'>): void
  openServer(id: string): void
}

export const useNavigationStore = create<NavigationState>((set) => ({
  view: 'home',
  go: (view) => set({ view, serverId: undefined }),
  openServer: (id) => set({ view: 'server', serverId: id })
}))

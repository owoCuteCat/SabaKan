import { create } from 'zustand'
import { LOG_LIMIT, type LogLine, type ServerSummary, type SystemInfo } from '@shared/servers'

interface ServersState {
  servers: ServerSummary[]
  loaded: boolean
  system: SystemInfo | null
  /** 画面で開いたことのあるサーバーのログ */
  logs: Record<string, LogLine[]>
  init(): Promise<void>
  loadLogs(id: string): Promise<void>
}

let subscribed = false

function upsert(list: ServerSummary[], summary: ServerSummary): ServerSummary[] {
  const index = list.findIndex((s) => s.meta.id === summary.meta.id)
  if (index === -1) return [...list, summary]
  const next = list.slice()
  next[index] = summary
  return next
}

export const useServersStore = create<ServersState>((set, get) => ({
  servers: [],
  loaded: false,
  system: null,
  logs: {},

  async init() {
    if (!subscribed) {
      subscribed = true
      window.sabakan.events.onServerChanged((summary) => {
        set((state) => {
          const previous = state.servers.find((s) => s.meta.id === summary.meta.id)
          const logs = { ...state.logs }
          // 新しく起動したら、前回のログは消す（メイン側と同じ動き）
          if (summary.state === 'starting' && previous?.state === 'stopped') {
            logs[summary.meta.id] = []
          }
          return { servers: upsert(state.servers, summary), logs }
        })
      })
      // mods フォルダなど、SabaKan の外で変わったものを、ウィンドウに戻ったときに反映する
      window.addEventListener('focus', () => {
        void window.sabakan.servers.list().then((result) => {
          if (result.ok) set({ servers: result.value })
        })
      })
      window.sabakan.events.onServerRemoved((id) => {
        set((state) => ({ servers: state.servers.filter((s) => s.meta.id !== id) }))
      })
      window.sabakan.events.onServerLog((id, lines) => {
        set((state) => {
          const current = state.logs[id]
          if (!current) return {}
          const next = current.concat(lines)
          return {
            logs: { ...state.logs, [id]: next.length > LOG_LIMIT ? next.slice(-LOG_LIMIT) : next }
          }
        })
      })
    }

    const [result, system] = await Promise.all([
      window.sabakan.servers.list(),
      window.sabakan.system.getInfo()
    ])
    set({ servers: result.ok ? result.value : get().servers, system, loaded: true })
  },

  async loadLogs(id) {
    const result = await window.sabakan.servers.getLogs(id)
    if (result.ok) set((state) => ({ logs: { ...state.logs, [id]: result.value } }))
  }
}))

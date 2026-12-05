import { useEffect } from 'react'
import { Sidebar } from './components/Sidebar'
import { useAppearance } from './hooks/useAppearance'
import { CreateServerPage } from './pages/create/CreateServerPage'
import { HomePage } from './pages/HomePage'
import { ServerPage } from './pages/server/ServerPage'
import { SettingsPage } from './pages/SettingsPage'
import { useNavigationStore } from './stores/navigation'
import { useServersStore } from './stores/servers'
import { useSettingsStore } from './stores/settings'
import { useUpdateStore } from './stores/update'

function App(): React.JSX.Element {
  const loadSettings = useSettingsStore((s) => s.load)
  const initServers = useServersStore((s) => s.init)
  const initUpdate = useUpdateStore((s) => s.init)
  const settingsReady = useSettingsStore((s) => s.settings !== null)
  const serversReady = useServersStore((s) => s.loaded)
  const servers = useServersStore((s) => s.servers)
  const view = useNavigationStore((s) => s.view)
  const serverId = useNavigationStore((s) => s.serverId)
  const openServer = useNavigationStore((s) => s.openServer)
  const go = useNavigationStore((s) => s.go)

  useAppearance()

  useEffect(() => {
    void loadSettings()
    void initServers()
    void initUpdate()
  }, [loadSettings, initServers, initUpdate])

  // サーバーがあれば、ホームの代わりに最初のサーバーを開く
  useEffect(() => {
    if (view === 'home' && servers.length > 0) openServer(servers[0].meta.id)
  }, [view, servers, openServer])

  // 開いていたサーバーが消えたらホームへ
  useEffect(() => {
    if (view === 'server' && serversReady && !servers.some((s) => s.meta.id === serverId)) {
      go('home')
    }
  }, [view, serverId, servers, serversReady, go])

  // 設定を読み込むまでは背景だけ出す（言語が一瞬切り替わって見えるのを防ぐ）
  if (!settingsReady || !serversReady) return <div className="h-full bg-background" />

  return (
    <div className="flex h-full">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* タイトルバーの帯。右上に Windows の最小化・閉じるボタンが重なる */}
        <div className="app-drag h-10 shrink-0" />
        <main className="min-h-0 flex-1 overflow-y-auto">
          {view === 'home' && <HomePage />}
          {view === 'create' && <CreateServerPage />}
          {view === 'settings' && <SettingsPage />}
          {view === 'server' && serverId && <ServerPage key={serverId} id={serverId} />}
        </main>
      </div>
    </div>
  )
}

export default App

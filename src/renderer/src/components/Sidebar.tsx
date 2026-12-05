import type { LucideIcon } from 'lucide-react'
import { Plus, Settings, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@renderer/lib/utils'
import { useNavigationStore } from '@renderer/stores/navigation'
import { useServersStore } from '@renderer/stores/servers'
import { useUpdateStore } from '@renderer/stores/update'
import { AppLogo } from './AppLogo'
import { StatusDot } from './StatusDot'

const itemClass = (active: boolean): string =>
  cn(
    'flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm transition-colors outline-none',
    'hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring',
    active && 'bg-sidebar-accent font-medium'
  )

function SidebarItem({
  icon: Icon,
  label,
  active,
  tone = 'default',
  onClick
}: {
  icon: LucideIcon
  label: string
  active: boolean
  tone?: 'default' | 'primary'
  onClick(): void
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        itemClass(active),
        tone === 'primary' ? 'text-sidebar-primary' : 'text-sidebar-foreground'
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </button>
  )
}

export function Sidebar(): React.JSX.Element {
  const { t } = useTranslation()
  const view = useNavigationStore((s) => s.view)
  const serverId = useNavigationStore((s) => s.serverId)
  const go = useNavigationStore((s) => s.go)
  const openServer = useNavigationStore((s) => s.openServer)
  const servers = useServersStore((s) => s.servers)
  const update = useUpdateStore((s) => s.status)
  const updateReady = update.phase === 'available' || update.phase === 'ready'

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
      {/* ここをつかんでウィンドウを動かせる。ロゴの上と、ロゴから「サーバー」の文字までの見た目の余白を 16px にそろえる */}
      <div className="app-drag flex h-[54px] shrink-0 items-start px-3 pt-3.5">
        <button
          type="button"
          onClick={() => go('home')}
          className="app-no-drag flex items-center gap-2 rounded-md px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <AppLogo className="size-6" />
          <span className="text-[15px] font-semibold tracking-tight">SabaKan</span>
        </button>
      </div>

      <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3">
        <p className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">{t('nav.servers')}</p>
        {servers.length === 0 && (
          <p className="px-2.5 py-1.5 text-sm text-muted-foreground">{t('nav.noServers')}</p>
        )}
        {servers.map((server) => {
          const active = view === 'server' && serverId === server.meta.id
          return (
            <button
              key={server.meta.id}
              type="button"
              onClick={() => openServer(server.meta.id)}
              aria-current={active ? 'page' : undefined}
              className={itemClass(active)}
            >
              <StatusDot server={server} />
              <span className="truncate">{server.meta.name}</span>
            </button>
          )
        })}
        <SidebarItem
          icon={Plus}
          label={t('nav.newServer')}
          tone="primary"
          active={view === 'create'}
          onClick={() => go('create')}
        />
      </nav>

      <div className="border-t border-sidebar-border p-3">
        {updateReady && (
          <button
            type="button"
            onClick={() => go('settings')}
            className="mb-2 flex w-full items-center gap-2 rounded-lg bg-primary-soft px-2.5 py-2 text-left text-xs font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
            {t('update.sidebar', { version: update.version ?? '' })}
          </button>
        )}
        <SidebarItem
          icon={Settings}
          label={t('nav.settings')}
          active={view === 'settings'}
          onClick={() => go('settings')}
        />
        <p className="px-2.5 pt-1.5 text-[11px] text-muted-foreground/60 select-none">
          Made by RaiRai
        </p>
      </div>
    </aside>
  )
}

import type { LucideIcon } from 'lucide-react'
import { Activity, MemoryStick, Package, RotateCcw, ShieldCheck, Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { StatusDot } from '@renderer/components/StatusDot'
import { Button } from '@renderer/components/ui/button'
import { useNow } from '@renderer/hooks/useNow'
import { formatDuration, formatGB } from '@renderer/lib/format'
import { isLoaderType, type ServerSummary } from '@shared/servers'
import { ShareCard } from './ShareCard'

function Card({
  icon: Icon,
  title,
  children,
  className
}: {
  icon: LucideIcon
  title: string
  children: React.ReactNode
  className?: string
}): React.JSX.Element {
  return (
    <section className={`rounded-xl border bg-card p-5 ${className ?? ''}`}>
      <h2 className="mb-3 flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  )
}

export function OverviewTab({
  server,
  onShowConsole,
  onShowMods
}: {
  server: ServerSummary
  onShowConsole(): void
  onShowMods(): void
}): React.JSX.Element {
  const { t } = useTranslation()
  const now = useNow(server.state === 'running')
  const crashed = server.state === 'stopped' && server.lastExit?.crashed

  return (
    <div className="grid grid-cols-2 gap-3">
      {!server.meta.lastStartedAt && (
        <section className="col-span-2 flex gap-3 rounded-xl bg-primary-soft p-4">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium">{t('server.firstStartTitle')}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t('server.firstStartBody')}
            </p>
          </div>
        </section>
      )}

      <Card icon={Activity} title={t('server.status')}>
        <p className="flex items-center gap-2 text-lg font-semibold">
          <StatusDot server={server} className="size-2.5" />
          {crashed ? t('state.crashed') : t(`state.${server.state}`)}
        </p>
        {server.state === 'running' && server.startedAt && (
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            {t('server.uptime', { time: formatDuration(now - server.startedAt) })}
          </p>
        )}
        {server.state === 'starting' && (
          <p className="mt-1 text-xs text-muted-foreground">{t('server.startingHint')}</p>
        )}
        {crashed && (
          <p className="mt-1 text-xs text-muted-foreground">
            {t('server.crashedHint', { code: server.lastExit?.code ?? '-' })}{' '}
            <button
              type="button"
              onClick={onShowConsole}
              className="text-primary underline-offset-4 hover:underline"
            >
              {t('server.showConsole')}
            </button>
          </p>
        )}
        {server.state === 'stopped' && !crashed && server.meta.lastStartedAt && (
          <p className="mt-1 text-xs text-muted-foreground">{t('server.stoppedHint')}</p>
        )}
        {server.state === 'running' && server.restarts > 0 && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-warning">
            <RotateCcw className="size-3.5" aria-hidden="true" />
            {t('server.restarted', { count: server.restarts })}
          </p>
        )}
      </Card>

      <Card icon={Users} title={t('server.players')}>
        <p className="text-lg font-semibold tabular-nums">
          {server.players.length}
          {server.maxPlayers !== undefined && (
            <span className="text-sm font-normal text-muted-foreground">
              {' '}
              / {server.maxPlayers}
            </span>
          )}
        </p>
        {server.players.length > 0 ? (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {server.players.map((name) => (
              <li key={name} className="rounded-md bg-muted px-2 py-0.5 text-xs">
                {name}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">{t('server.noPlayers')}</p>
        )}
      </Card>

      <ShareCard server={server} />

      <Card icon={MemoryStick} title={t('server.memory')}>
        <p className="text-lg font-semibold">{formatGB(server.meta.memoryMB.max)}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {server.meta.loaderVersion
            ? t('server.runtimeLoader', {
                loader: t(`types.${server.meta.type}`),
                version: server.meta.loaderVersion,
                java: server.meta.javaMajor
              })
            : t('server.runtimeInfo', { java: server.meta.javaMajor })}
        </p>
      </Card>

      {isLoaderType(server.meta.type) && (
        <Card icon={Package} title={t('server.mods')}>
          <p className="text-lg font-semibold tabular-nums">
            {t('server.modCount', { count: server.modCount ?? 0 })}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {server.meta.modpack
              ? t('server.fromModpack', { name: server.meta.modpack.name })
              : t('server.modsHint')}
          </p>
          <Button variant="outline" size="sm" className="mt-3" onClick={onShowMods}>
            <Package aria-hidden="true" />
            {t('server.manageMods')}
          </Button>
        </Card>
      )}
    </div>
  )
}

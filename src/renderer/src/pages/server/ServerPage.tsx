import { useState } from 'react'
import {
  FolderOpen,
  Info,
  LoaderCircle,
  PackagePlus,
  Play,
  RotateCcw,
  Square,
  Trash2,
  TriangleAlert,
  X
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { StatusDot } from '@renderer/components/StatusDot'
import { useNow } from '@renderer/hooks/useNow'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renderer/components/ui/tabs'
import { errorMessage } from '@renderer/lib/errors'
import { useServersStore } from '@renderer/stores/servers'
import type { MissingDependency } from '@shared/mods'
import { isLoaderType, type AppError, type ServerSummary } from '@shared/servers'
import { BackupsTab } from './BackupsTab'
import { ConsoleTab } from './ConsoleTab'
import { CrashPanel } from './CrashPanel'
import { ModsTab } from './ModsTab'
import { OverviewTab } from './OverviewTab'
import { PlayersTab } from './PlayersTab'
import { SettingsTab } from './SettingsTab'

function PowerButton({
  server,
  starting,
  onStart,
  onError
}: {
  server: ServerSummary
  /** 起動前のチェック中 */
  starting: boolean
  onStart(): void
  onError(error: AppError | null): void
}): React.JSX.Element {
  const { t } = useTranslation()
  const [pending, setPending] = useState(false)
  const id = server.meta.id

  async function stop(): Promise<void> {
    setPending(true)
    onError(null)
    const result = await window.sabakan.servers.stop(id)
    setPending(false)
    if (!result.ok) onError(result.error)
  }

  if (server.state === 'stopped') {
    const busy = pending || starting
    return (
      <Button onClick={onStart} disabled={busy}>
        {busy ? (
          <LoaderCircle className="animate-spin" aria-hidden="true" />
        ) : (
          <Play aria-hidden="true" />
        )}
        {t('server.start')}
      </Button>
    )
  }
  if (server.state === 'stopping') {
    return (
      <Button variant="outline" disabled>
        <LoaderCircle className="animate-spin" aria-hidden="true" />
        {t('state.stopping')}
      </Button>
    )
  }
  return (
    <Button variant="outline" onClick={() => void stop()}>
      <Square aria-hidden="true" />
      {t('server.stop')}
    </Button>
  )
}

function DeleteButton({ server }: { server: ServerSummary }): React.JSX.Element {
  const { t } = useTranslation()
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<AppError | null>(null)

  if (server.state !== 'stopped') return <></>

  if (!confirming) {
    return (
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('server.delete')}
        title={t('server.delete')}
        onClick={() => setConfirming(true)}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    )
  }

  return (
    <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-card py-1 pr-1 pl-3">
      <span className="text-xs">{error ? errorMessage(t, error) : t('server.deleteConfirm')}</span>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        {t('common.cancel')}
      </Button>
      <Button
        variant="destructive"
        size="sm"
        onClick={async () => {
          const result = await window.sabakan.servers.remove(server.meta.id)
          if (!result.ok) setError(result.error)
        }}
      >
        {t('server.deleteAction')}
      </Button>
    </div>
  )
}

/** 異常終了から自動で再起動するまでの案内 */
function RestartBanner({ server }: { server: ServerSummary }): React.JSX.Element {
  const { t } = useTranslation()
  const now = useNow(true)
  const seconds = Math.max(0, Math.ceil(((server.restartAt ?? now) - now) / 1000))
  return (
    <div
      role="status"
      className="mt-4 flex items-center gap-3 rounded-xl border border-warning/40 bg-card p-4 text-sm"
    >
      <RotateCcw className="size-4 shrink-0 text-warning" aria-hidden="true" />
      <p className="min-w-0 flex-1 leading-relaxed">
        {t('server.restartPending', { seconds, count: server.restarts })}
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={() => void window.sabakan.servers.stop(server.meta.id)}
      >
        {t('server.restartCancel')}
      </Button>
    </div>
  )
}

/** 起動の前に見つかった、足りない前提 Mod の案内 */
function StartCheckPanel({
  id,
  missing,
  onStart,
  onCancel
}: {
  id: string
  missing: MissingDependency[]
  onStart(): Promise<void>
  onCancel(): void
}): React.JSX.Element {
  const { t } = useTranslation()
  const [working, setWorking] = useState(false)
  const [failed, setFailed] = useState<string[]>([])
  const [error, setError] = useState<AppError | null>(null)

  async function installAndStart(): Promise<void> {
    setWorking(true)
    setError(null)
    const notFound: string[] = []
    for (const dep of missing) {
      const res = await window.sabakan.mods.installById(id, dep.modId)
      if (!res.ok) {
        if (res.error.code === 'notFound' || res.error.code === 'noCompatibleVersion') {
          notFound.push(dep.modId)
        } else {
          setError(res.error)
          setWorking(false)
          return
        }
      }
    }
    setWorking(false)
    if (notFound.length > 0) {
      setFailed(notFound)
      return
    }
    await onStart()
  }

  return (
    <section
      role="alert"
      aria-labelledby="start-check-title"
      className="mt-4 rounded-xl border border-warning/40 bg-card p-5"
    >
      <div className="flex items-center gap-2">
        <TriangleAlert className="size-4 shrink-0 text-warning" aria-hidden="true" />
        <h2 id="start-check-title" className="text-sm font-semibold">
          {t('startCheck.title')}
        </h2>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t('startCheck.body')}</p>
      <ul className="mt-3 space-y-2">
        {missing.map((dep) => (
          <li key={dep.modId} className="rounded-lg bg-muted px-3.5 py-2.5">
            <p className="font-mono text-sm font-medium">{dep.modId}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t('startCheck.requiredBy', { names: dep.requiredBy.join(', ') })}
              {dep.disabled && ` ・ ${t('startCheck.disabled')}`}
            </p>
          </li>
        ))}
      </ul>
      {failed.length > 0 && (
        <p className="mt-3 text-sm text-destructive">
          {t('startCheck.failed', { names: failed.join(', ') })}
        </p>
      )}
      {error && <p className="mt-3 text-sm text-destructive">{errorMessage(t, error)}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {failed.length === 0 && (
          <Button disabled={working} onClick={() => void installAndStart()}>
            {working ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <PackagePlus aria-hidden="true" />
            )}
            {working ? t('startCheck.installing') : t('startCheck.install')}
          </Button>
        )}
        <Button
          variant={failed.length > 0 ? 'default' : 'outline'}
          disabled={working}
          onClick={() => void onStart()}
        >
          <Play aria-hidden="true" />
          {t('startCheck.startAnyway')}
        </Button>
        <Button variant="ghost" disabled={working} onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </section>
  )
}

/** 起動するときに、クライアント専用 Mod を自動で無効にしたお知らせ */
function AutoDisabledBanner({
  names,
  onShowMods,
  onClose
}: {
  names: string[]
  onShowMods(): void
  onClose(): void
}): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <div
      role="status"
      className="mt-4 flex items-start gap-3 rounded-xl border border-primary/30 bg-card p-4 text-sm"
    >
      <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="leading-relaxed break-words">
          {t('server.autoDisabled', { names: names.join(', ') })}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">{t('server.autoDisabledHint')}</p>
      </div>
      <Button variant="outline" size="sm" onClick={onShowMods}>
        {t('server.autoDisabledOpen')}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('mods.close')}
        title={t('mods.close')}
        onClick={onClose}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}

export function ServerPage({ id }: { id: string }): React.JSX.Element {
  const { t } = useTranslation()
  const server = useServersStore((s) => s.servers.find((x) => x.meta.id === id))
  const [error, setError] = useState<AppError | null>(null)
  const [tab, setTab] = useState('overview')
  const [checking, setChecking] = useState(false)
  const [missing, setMissing] = useState<MissingDependency[] | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)

  if (!server) return <></>

  async function start(): Promise<void> {
    setMissing(null)
    setError(null)
    const result = await window.sabakan.servers.start(id)
    if (!result.ok) setError(result.error)
  }

  /** 起動ボタン：Mod サーバーは先に前提 Mod を確かめる */
  async function requestStart(): Promise<void> {
    if (!server || !isLoaderType(server.meta.type)) return start()
    setChecking(true)
    setError(null)
    const check = await window.sabakan.servers.checkStart(id)
    setChecking(false)
    if (check.ok && check.value.missing.length > 0) setMissing(check.value.missing)
    else await start()
  }
  const crashed = server.state === 'stopped' && server.lastExit?.crashed
  const restartPending = server.state === 'stopped' && server.restartAt !== undefined
  const loader = isLoaderType(server.meta.type)
  const currentTab = tab === 'mods' && !loader ? 'overview' : tab
  const autoDisabled = server.autoDisabledMods ?? []
  const autoDisabledKey = autoDisabled.join('\n')

  return (
    <div className="mx-auto flex h-full max-w-5xl flex-col px-10 pt-4 pb-6">
      <header className="flex items-center gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 className="truncate text-xl font-semibold tracking-tight">{server.meta.name}</h1>
            <Badge variant="secondary" className="bg-primary-soft font-normal text-primary">
              {t(`types.${server.meta.type}`)} {server.meta.mcVersion}
            </Badge>
          </div>
          <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            <StatusDot server={server} />
            {crashed ? t('state.crashed') : t(`state.${server.state}`)}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <DeleteButton server={server} />
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('server.openFolder')}
            title={t('server.openFolder')}
            onClick={() => void window.sabakan.servers.openPath(id, 'server')}
          >
            <FolderOpen aria-hidden="true" />
          </Button>
          <PowerButton
            server={server}
            starting={checking}
            onStart={() => void requestStart()}
            onError={setError}
          />
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-xl border border-destructive/40 bg-card p-4 text-sm"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
          <p className="leading-relaxed">{errorMessage(t, error)}</p>
        </div>
      )}

      {missing && server.state === 'stopped' && (
        <StartCheckPanel
          id={id}
          missing={missing}
          onStart={start}
          onCancel={() => setMissing(null)}
        />
      )}

      {autoDisabled.length > 0 && dismissed !== autoDisabledKey && (
        <AutoDisabledBanner
          names={autoDisabled}
          onShowMods={() => setTab('mods')}
          onClose={() => setDismissed(autoDisabledKey)}
        />
      )}

      {restartPending && <RestartBanner server={server} />}

      {crashed && !restartPending && (
        <CrashPanel
          server={server}
          onShowConsole={() => setTab('console')}
          onShowSettings={() => setTab('settings')}
          onShowMods={() => setTab('mods')}
          onStart={() => void requestStart()}
        />
      )}

      <Tabs value={currentTab} onValueChange={setTab} className="mt-5 min-h-0 flex-1 gap-4">
        <TabsList>
          <TabsTrigger value="overview">{t('server.tabOverview')}</TabsTrigger>
          <TabsTrigger value="console">{t('server.tabConsole')}</TabsTrigger>
          <TabsTrigger value="players">{t('server.tabPlayers')}</TabsTrigger>
          {loader && <TabsTrigger value="mods">{t('server.tabMods')}</TabsTrigger>}
          <TabsTrigger value="backups">{t('server.tabBackups')}</TabsTrigger>
          <TabsTrigger value="settings">{t('server.tabSettings')}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <OverviewTab
            server={server}
            onShowConsole={() => setTab('console')}
            onShowMods={() => setTab('mods')}
          />
        </TabsContent>
        <TabsContent value="console" className="min-h-0">
          <ConsoleTab server={server} />
        </TabsContent>
        <TabsContent value="players">
          <PlayersTab server={server} />
        </TabsContent>
        {loader && (
          <TabsContent value="mods">
            <ModsTab server={server} />
          </TabsContent>
        )}
        <TabsContent value="backups">
          <BackupsTab server={server} />
        </TabsContent>
        <TabsContent value="settings">
          <SettingsTab server={server} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

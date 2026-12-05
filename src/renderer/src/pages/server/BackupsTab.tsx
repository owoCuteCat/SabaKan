import { useCallback, useEffect, useState } from 'react'
import {
  ArchiveRestore,
  CircleCheck,
  DatabaseBackup,
  FolderOpen,
  LoaderCircle,
  RotateCcw,
  Trash2
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@renderer/components/ui/select'
import { Switch } from '@renderer/components/ui/switch'
import { errorMessage } from '@renderer/lib/errors'
import {
  BACKUP_INTERVALS,
  DEFAULT_BACKUP,
  type BackupInfo,
  type BackupSettings
} from '@shared/backups'
import type { AppError, Result, ServerSummary } from '@shared/servers'

const KEEP_CHOICES = [3, 5, 10, 20, 50]

function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function Row({
  label,
  hint,
  htmlFor,
  children
}: {
  label: string
  hint?: string
  htmlFor?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-6 px-5 py-3.5">
      <div>
        <label htmlFor={htmlFor} className="text-sm font-medium">
          {label}
        </label>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function BackupRow({
  backup,
  canRestore,
  busy,
  onRestore,
  onDelete
}: {
  backup: BackupInfo
  canRestore: boolean
  busy: boolean
  onRestore(): void
  onDelete(): void
}): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const [confirm, setConfirm] = useState<'restore' | 'delete' | null>(null)
  const date = new Date(backup.createdAt).toLocaleString(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short'
  })
  return (
    <li className="flex items-center gap-3 px-5 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium tabular-nums">{date}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {t(`backups.kinds.${backup.kind}`)} ・ {formatSize(backup.size)}
        </p>
      </div>
      {confirm ? (
        <div className="flex items-center gap-2">
          <span className="text-xs">
            {confirm === 'restore' ? t('backups.restoreConfirm') : t('backups.deleteConfirm')}
          </span>
          <Button variant="ghost" size="sm" onClick={() => setConfirm(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={confirm === 'delete' ? 'destructive' : 'default'}
            size="sm"
            disabled={busy}
            onClick={() => {
              setConfirm(null)
              if (confirm === 'restore') onRestore()
              else onDelete()
            }}
          >
            {confirm === 'restore' ? t('backups.restore') : t('backups.delete')}
          </Button>
        </div>
      ) : (
        <>
          <Button
            variant="outline"
            size="sm"
            disabled={!canRestore || busy}
            title={canRestore ? undefined : t('backups.stopToRestore')}
            onClick={() => setConfirm('restore')}
          >
            <ArchiveRestore aria-hidden="true" />
            {t('backups.restore')}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={busy}
            aria-label={t('backups.delete')}
            title={t('backups.delete')}
            onClick={() => setConfirm('delete')}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </>
      )}
    </li>
  )
}

/** バックアップと、もしものときの自動再起動 */
export function BackupsTab({ server }: { server: ServerSummary }): React.JSX.Element {
  const { t } = useTranslation()
  const id = server.meta.id
  const settings = server.meta.backup ?? DEFAULT_BACKUP
  const [backups, setBackups] = useState<BackupInfo[] | null>(null)
  const [error, setError] = useState<AppError | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const stopped = server.state === 'stopped' && !server.restartAt
  const canBackup = (server.state === 'stopped' || server.state === 'running') && !server.backingUp

  const apply = useCallback((res: Result<BackupInfo[]>): void => {
    if (res.ok) setBackups(res.value)
    else setError(res.error)
  }, [])

  const reload = useCallback(
    async (): Promise<void> => apply(await window.sabakan.backups.list(id)),
    [apply, id]
  )

  // バックアップが終わったとき（自動のものも）に一覧を読み直す
  useEffect(() => {
    if (server.backingUp) return
    let cancelled = false
    void window.sabakan.backups.list(id).then((res) => {
      if (!cancelled) apply(res)
    })
    return () => {
      cancelled = true
    }
  }, [apply, id, server.backingUp])

  async function saveSettings(patch: Partial<BackupSettings>): Promise<void> {
    const res = await window.sabakan.servers.updateOptions(id, {
      backup: { ...settings, ...patch }
    })
    setError(res.ok ? null : res.error)
  }

  async function act(
    fn: () => Promise<{ ok: boolean; error?: AppError }>,
    message: string
  ): Promise<void> {
    setBusy(true)
    setDone(null)
    const res = await fn()
    setBusy(false)
    if (res.ok) {
      setError(null)
      setDone(message)
    } else if (res.error) setError(res.error)
    await reload()
  }

  return (
    <div className="space-y-6 pb-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={!canBackup || busy}
          onClick={() => void act(() => window.sabakan.backups.create(id), t('backups.created'))}
        >
          {server.backingUp ? (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          ) : (
            <DatabaseBackup aria-hidden="true" />
          )}
          {server.backingUp ? t('backups.working') : t('backups.create')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void window.sabakan.servers.openPath(id, 'backups')}
        >
          <FolderOpen aria-hidden="true" />
          {t('backups.openFolder')}
        </Button>
        <p className="ml-auto text-xs text-muted-foreground">{t('backups.runningNote')}</p>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(t, error)}
        </p>
      )}
      {done && (
        <p role="status" className="flex items-center gap-2 text-sm text-success">
          <CircleCheck className="size-4" aria-hidden="true" />
          {done}
        </p>
      )}

      <section>
        <h2 className="mb-2 text-xs font-medium text-muted-foreground">{t('backups.autoTitle')}</h2>
        <div className="divide-y rounded-xl border bg-card">
          <Row label={t('backups.interval')} htmlFor={`interval-${id}`}>
            <Select
              value={String(settings.intervalHours)}
              onValueChange={(v) => void saveSettings({ intervalHours: Number(v) })}
            >
              <SelectTrigger id={`interval-${id}`} className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BACKUP_INTERVALS.map((h) => (
                  <SelectItem key={h} value={String(h)}>
                    {h === 0 ? t('backups.intervalOff') : t('backups.everyHours', { count: h })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
          <Row label={t('backups.onStop')} hint={t('backups.onStopHint')} htmlFor={`onstop-${id}`}>
            <Switch
              id={`onstop-${id}`}
              checked={settings.onStop}
              onCheckedChange={(onStop) => void saveSettings({ onStop })}
            />
          </Row>
          <Row label={t('backups.keep')} hint={t('backups.keepHint')} htmlFor={`keep-${id}`}>
            <Select
              value={String(settings.keep)}
              onValueChange={(v) => void saveSettings({ keep: Number(v) })}
            >
              <SelectTrigger id={`keep-${id}`} className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[...new Set([...KEEP_CHOICES, settings.keep])]
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {t('backups.keepCount', { count: n })}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </Row>
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-xs font-medium text-muted-foreground">
          {t('backups.restartTitle')}
        </h2>
        <div className="rounded-xl border bg-card">
          <Row
            label={t('backups.autoRestart')}
            hint={t('backups.autoRestartHint')}
            htmlFor={`restart-${id}`}
          >
            <Switch
              id={`restart-${id}`}
              checked={server.meta.autoRestart !== false}
              onCheckedChange={(autoRestart) =>
                void window.sabakan.servers.updateOptions(id, { autoRestart })
              }
            />
          </Row>
        </div>
      </section>

      <section>
        <h2 className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <RotateCcw className="size-3.5" aria-hidden="true" />
          {t('backups.listTitle')}
        </h2>
        {backups && backups.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t('backups.empty')}
          </p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {backups?.map((b) => (
              <BackupRow
                key={b.file}
                backup={b}
                canRestore={stopped}
                busy={busy || server.backingUp}
                onRestore={() =>
                  void act(() => window.sabakan.backups.restore(id, b.file), t('backups.restored'))
                }
                onDelete={() =>
                  void act(() => window.sabakan.backups.remove(id, b.file), t('backups.deleted'))
                }
              />
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {t('backups.restoreHint')}
        </p>
      </section>
    </div>
  )
}

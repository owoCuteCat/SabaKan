import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArrowLeft,
  CircleCheck,
  ExternalLink,
  Download,
  FileArchive,
  FolderOpen,
  LoaderCircle,
  Lock,
  Package,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  TriangleAlert,
  Upload
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Switch } from '@renderer/components/ui/switch'
import { errorMessage } from '@renderer/lib/errors'
import { cn } from '@renderer/lib/utils'
import type {
  InstalledMod,
  ModAddResult,
  ModList,
  ModSearchHit,
  ModSearchResult
} from '@shared/mods'
import type { AppError, Result, ServerSummary } from '@shared/servers'

interface Notice {
  kind: 'success' | 'warning' | 'error'
  text: string
  items?: string[]
  /** 小さな注意書き */
  note?: string
  actions?: { label: string; icon?: typeof Archive; onClick(): void }[]
}

function NoticeBox({ notice, onClose }: { notice: Notice; onClose(): void }): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <div
      role={notice.kind === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-3 rounded-xl border bg-card p-3.5 text-sm',
        notice.kind === 'error' && 'border-destructive/40',
        notice.kind === 'warning' && 'border-warning/40',
        notice.kind === 'success' && 'border-success/40'
      )}
    >
      {notice.kind === 'success' ? (
        <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
      ) : (
        <TriangleAlert
          className={cn(
            'mt-0.5 size-4 shrink-0',
            notice.kind === 'error' ? 'text-destructive' : 'text-warning'
          )}
          aria-hidden="true"
        />
      )}
      <div className="min-w-0 flex-1">
        <p className="leading-relaxed">{notice.text}</p>
        {notice.items && notice.items.length > 0 && (
          <p className="mt-1 text-xs break-words text-muted-foreground">
            {notice.items.join(', ')}
          </p>
        )}
        {notice.note && <p className="mt-1 text-xs text-muted-foreground">{notice.note}</p>}
        {notice.actions && notice.actions.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {notice.actions.map(({ label, icon: Icon, onClick }) => (
              <Button key={label} variant="outline" size="sm" onClick={onClick}>
                {Icon && <Icon aria-hidden="true" />}
                {label}
              </Button>
            ))}
          </div>
        )}
      </div>
      <Button variant="ghost" size="sm" onClick={onClose}>
        {t('mods.close')}
      </Button>
    </div>
  )
}

function ModIcon({ url }: { url?: string }): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  if (!url || failed) {
    return (
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Package className="size-4" aria-hidden="true" />
      </span>
    )
  }
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className="size-9 shrink-0 rounded-lg bg-muted object-cover"
    />
  )
}

const formatDownloads = (n: number, lang: string): string =>
  new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 }).format(n)

function ModRow({
  mod,
  locked,
  busy,
  onToggle,
  onRemove
}: {
  mod: InstalledMod
  locked: boolean
  busy: boolean
  onToggle(enabled: boolean): void
  onRemove(): void
}): React.JSX.Element {
  const { t } = useTranslation()
  const [confirming, setConfirming] = useState(false)
  const label = mod.name ?? mod.file
  return (
    <li className={cn('flex items-center gap-3 px-4 py-3', !mod.enabled && 'opacity-60')}>
      <ModIcon url={mod.modrinth?.iconUrl} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
          <span className="truncate">{label}</span>
          {mod.version && (
            <span className="text-xs font-normal text-muted-foreground">{mod.version}</span>
          )}
          {mod.issues.map((issue) => (
            <Badge
              key={issue}
              variant="outline"
              className="border-warning/50 text-[11px] font-normal text-warning"
            >
              {t(`mods.issues.${issue}`)}
            </Badge>
          ))}
          {mod.update && (
            <Badge
              variant="secondary"
              className="bg-primary-soft text-[11px] font-normal text-primary"
            >
              {t('mods.updateBadge', { version: mod.update.versionNumber })}
            </Badge>
          )}
          {!mod.enabled && (
            <Badge variant="secondary" className="text-[11px] font-normal">
              {t('mods.disabled')}
            </Badge>
          )}
          {mod.kept && mod.enabled && (
            <Badge variant="secondary" className="text-[11px] font-normal">
              {t('mods.kept')}
            </Badge>
          )}
        </p>
        <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{mod.file}</p>
      </div>
      {confirming ? (
        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={busy}
            onClick={() => {
              setConfirming(false)
              onRemove()
            }}
          >
            {t('mods.removeConfirm')}
          </Button>
        </div>
      ) : (
        <>
          <Switch
            checked={mod.enabled}
            disabled={locked || busy}
            aria-label={t('mods.enableLabel', { name: label })}
            onCheckedChange={onToggle}
          />
          <Button
            variant="ghost"
            size="icon"
            disabled={locked || busy}
            aria-label={t('mods.remove', { name: label })}
            title={t('mods.remove', { name: label })}
            onClick={() => setConfirming(true)}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </>
      )}
    </li>
  )
}

function SearchView({
  server,
  locked,
  onBack,
  onInstalled
}: {
  server: ServerSummary
  locked: boolean
  onBack(): void
  onInstalled(notice: Notice): void
}): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const id = server.meta.id
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<ModSearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<AppError | null>(null)
  const [installing, setInstalling] = useState<string | null>(null)
  const request = useRef(0)

  const load = useCallback(
    async (text: string, offset: number): Promise<void> => {
      const n = ++request.current
      setLoading(true)
      const res = await window.sabakan.mods.search(id, text, offset)
      if (n !== request.current) return
      setLoading(false)
      if (!res.ok) {
        setError(res.error)
        return
      }
      setError(null)
      setResult((current) =>
        offset > 0 && current
          ? { ...res.value, hits: [...current.hits, ...res.value.hits] }
          : res.value
      )
    },
    [id]
  )

  // 入力が止まってから検索する
  useEffect(() => {
    const timer = setTimeout(() => void load(query, 0), query ? 350 : 0)
    return () => clearTimeout(timer)
  }, [query, load])

  async function install(hit: ModSearchHit): Promise<void> {
    setInstalling(hit.projectId)
    const res = await window.sabakan.mods.install(id, hit.projectId)
    setInstalling(null)
    if (!res.ok) {
      onInstalled({ kind: 'error', text: errorMessage(t, res.error) })
      return
    }
    setResult((current) =>
      current
        ? {
            ...current,
            hits: current.hits.map((h) =>
              h.projectId === hit.projectId ? { ...h, installed: true } : h
            )
          }
        : current
    )
    const { installed, skippedClientOnly } = res.value
    onInstalled({
      kind: skippedClientOnly.length > 0 ? 'warning' : 'success',
      text:
        installed.length > 0
          ? t('mods.installed', { names: installed.join(', ') })
          : t('mods.alreadyInstalled', { name: hit.title }),
      items:
        skippedClientOnly.length > 0
          ? [t('mods.skippedClientOnly', { names: skippedClientOnly.join(', ') })]
          : undefined
    })
  }

  return (
    <div>
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          {t('mods.backToList')}
        </Button>
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('mods.searchPlaceholder')}
            aria-label={t('mods.searchPlaceholder')}
            className="pl-9"
          />
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {t('mods.searchHint', {
          loader: t(`types.${server.meta.type}`),
          version: server.meta.mcVersion
        })}
      </p>

      {error && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {errorMessage(t, error)}
        </p>
      )}
      {result && result.hits.length === 0 && !loading && (
        <p className="mt-6 text-center text-sm text-muted-foreground">{t('mods.noResults')}</p>
      )}
      <ul className="mt-3 divide-y rounded-xl border bg-card" aria-busy={loading}>
        {result?.hits.map((hit) => (
          <li key={hit.projectId} className="flex items-start gap-3 px-4 py-3">
            <ModIcon url={hit.iconUrl} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                <button
                  type="button"
                  className="truncate text-left hover:underline"
                  onClick={() =>
                    void window.sabakan.app.openExternal({ kind: 'modrinth', slug: hit.slug })
                  }
                >
                  {hit.title}
                </button>
                <span className="text-xs font-normal text-muted-foreground">
                  {t('mods.byAuthor', { author: hit.author })} ・{' '}
                  {t('mods.downloads', { count: formatDownloads(hit.downloads, i18n.language) })}
                </span>
              </p>
              <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                {hit.description}
              </p>
              {hit.clientOnly && (
                <p className="mt-1 text-xs text-warning">{t('mods.clientOnlyHint')}</p>
              )}
            </div>
            {hit.installed ? (
              <Badge variant="secondary" className="mt-1 font-normal">
                {t('mods.added')}
              </Badge>
            ) : (
              <Button
                size="sm"
                className="mt-1"
                disabled={locked || hit.clientOnly || installing !== null}
                onClick={() => void install(hit)}
              >
                {installing === hit.projectId ? (
                  <LoaderCircle className="animate-spin" aria-hidden="true" />
                ) : (
                  <Plus aria-hidden="true" />
                )}
                {t('mods.add')}
              </Button>
            )}
          </li>
        ))}
        {loading && (
          <li className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            {t('mods.searching')}
          </li>
        )}
      </ul>
      {result && !loading && result.hits.length < result.total && (
        <div className="mt-3 flex justify-center">
          <Button variant="outline" size="sm" onClick={() => void load(query, result.hits.length)}>
            {t('mods.more')}
          </Button>
        </div>
      )}
      <p className="mt-4 text-[11px] text-muted-foreground">{t('mods.poweredBy')}</p>
    </div>
  )
}

/** Mod の一覧・検索・追加・更新・友達用パック */
export function ModsTab({ server }: { server: ServerSummary }): React.JSX.Element {
  const { t } = useTranslation()
  const id = server.meta.id
  const locked = server.state !== 'stopped'
  const [view, setView] = useState<'list' | 'search'>('list')
  const [list, setList] = useState<ModList | null>(null)
  const [loadError, setLoadError] = useState<AppError | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [dragging, setDragging] = useState(false)

  const apply = useCallback((res: Result<ModList>): void => {
    if (res.ok) {
      setList(res.value)
      setLoadError(null)
    } else setLoadError(res.error)
  }, [])

  const reload = useCallback(
    async (): Promise<void> => apply(await window.sabakan.mods.list(id)),
    [apply, id]
  )

  // Mod の数やサーバーの状態が変わったら一覧を読み直す
  useEffect(() => {
    let cancelled = false
    void window.sabakan.mods.list(id).then((res) => {
      if (!cancelled) apply(res)
    })
    return () => {
      cancelled = true
    }
  }, [apply, id, server.modCount, server.state])

  /** 操作を1つずつ実行し、結果を出す */
  async function run<T>(
    key: string,
    action: () => Promise<Result<T>>,
    describe: (value: T) => Notice | null
  ): Promise<void> {
    setBusy(key)
    const res = await action()
    setBusy(null)
    if (res.ok) setNotice(describe(res.value))
    else setNotice({ kind: 'error', text: errorMessage(t, res.error) })
    await reload()
  }

  /** 追加の結果。クライアント専用で入れなかったものには「それでも入れる」を出す */
  function addedNotice(result: ModAddResult): Notice | null {
    const { added, skippedClientOnly: skipped } = result
    if (skipped.length === 0) {
      return added.length > 0 ? { kind: 'success', text: t('mods.addedFiles'), items: added } : null
    }
    return {
      kind: 'warning',
      text:
        (added.length > 0 ? `${t('mods.addedSome', { count: added.length })} ` : '') +
        t('mods.skippedClientOnlyAdd'),
      items: skipped.map((m) => m.name),
      actions: [
        {
          label: t('mods.addAnyway'),
          icon: Plus,
          onClick: () =>
            void run(
              'add',
              () =>
                window.sabakan.mods.addPaths(
                  id,
                  skipped.map((m) => m.path),
                  true
                ),
              addedNotice
            )
        }
      ]
    }
  }

  /** 保存したファイルを「フォルダで表示」するボタン */
  const showFileAction = (file: string): NonNullable<Notice['actions']>[number] => ({
    label: t('mods.showFile'),
    icon: FolderOpen,
    onClick: () => void window.sabakan.app.showSavedFile(file)
  })

  function onDrop(event: React.DragEvent): void {
    event.preventDefault()
    setDragging(false)
    if (locked) return
    const paths = [...event.dataTransfer.files]
      .filter((f) => f.name.toLowerCase().endsWith('.jar'))
      .map((f) => window.sabakan.app.pathForFile(f))
      .filter(Boolean)
    if (paths.length === 0) {
      setNotice({ kind: 'warning', text: t('mods.dropOnlyJar') })
      return
    }
    void run('add', () => window.sabakan.mods.addPaths(id, paths), addedNotice)
  }

  const mods = list?.mods ?? []
  const updates = mods.filter((m) => m.update && m.enabled).length
  const clientOnly = mods.filter(
    (m) => m.enabled && !m.kept && m.issues.includes('clientOnly')
  ).length

  if (view === 'search') {
    return (
      <SearchView
        server={server}
        locked={locked}
        onBack={() => setView('list')}
        onInstalled={(n) => {
          setNotice(n)
          void reload()
        }}
      />
    )
  }

  return (
    <div
      className={cn('space-y-4 rounded-xl', dragging && 'ring-2 ring-primary ring-offset-4')}
      onDragOver={(e) => {
        if (locked) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      {locked && (
        <div className="flex items-center gap-3 rounded-xl bg-muted p-3.5 text-sm">
          <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {t('mods.locked')}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => setView('search')}>
          <Search aria-hidden="true" />
          {t('mods.find')}
        </Button>
        <Button
          variant="outline"
          disabled={locked || busy !== null}
          onClick={() => void run('add', () => window.sabakan.mods.addFiles(id), addedNotice)}
        >
          <Upload aria-hidden="true" />
          {t('mods.addFile')}
        </Button>
        {updates > 0 && (
          <Button
            variant="outline"
            disabled={locked || busy !== null}
            onClick={() =>
              void run(
                'update',
                () => window.sabakan.mods.update(id),
                (r) => ({
                  kind: r.failed.length > 0 ? 'warning' : 'success',
                  text: t('mods.updated', { count: r.updated.length }),
                  items:
                    r.failed.length > 0
                      ? [t('mods.updateFailed', { names: r.failed.join(', ') })]
                      : undefined
                })
              )
            }
          >
            {busy === 'update' ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            {t('mods.updateAll', { count: updates })}
          </Button>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy !== null || mods.length === 0}
            onClick={() =>
              void run(
                'export',
                () => window.sabakan.mods.exportPack(id),
                (r) =>
                  r.file
                    ? {
                        kind: r.manual.length > 0 ? 'warning' : 'success',
                        text: t('mods.exported', { count: r.included }),
                        items:
                          r.manual.length > 0
                            ? [t('mods.exportManual', { names: r.manual.join(', ') })]
                            : undefined,
                        actions: [showFileAction(r.file)]
                      }
                    : null
              )
            }
          >
            {busy === 'export' ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <Share2 aria-hidden="true" />
            )}
            {t('mods.export')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy !== null || mods.length === 0}
            onClick={() =>
              void run(
                'zip',
                () => window.sabakan.mods.zip(id),
                (r) =>
                  r.file
                    ? {
                        kind: 'success',
                        text: t('mods.zipped', { count: r.count }),
                        items:
                          r.skipped.length > 0
                            ? [t('mods.zipSkipped', { names: r.skipped.join(', ') })]
                            : undefined,
                        note: t('mods.zipLicense'),
                        actions: [
                          {
                            label: t('mods.openGigafile'),
                            icon: ExternalLink,
                            onClick: () =>
                              void window.sabakan.app.openExternal({ kind: 'gigafile' })
                          },
                          showFileAction(r.file)
                        ]
                      }
                    : null
              )
            }
          >
            {busy === 'zip' ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <Archive aria-hidden="true" />
            )}
            {t('mods.zip')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={locked || busy !== null}
            onClick={() =>
              void run(
                'import',
                () => window.sabakan.mods.importPack(id),
                (r) =>
                  r.imported
                    ? {
                        kind: 'success',
                        text: t('mods.imported', { count: r.mods }),
                        items: r.folders
                      }
                    : null
              )
            }
          >
            <FileArchive aria-hidden="true" />
            {t('mods.importPack')}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('server.openMods')}
            title={t('server.openMods')}
            onClick={() => void window.sabakan.servers.openPath(id, 'mods')}
          >
            <FolderOpen aria-hidden="true" />
          </Button>
        </div>
      </div>

      {notice && <NoticeBox notice={notice} onClose={() => setNotice(null)} />}

      {clientOnly > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-warning/40 bg-card p-3.5 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          <p className="min-w-0 flex-1 leading-relaxed">
            {t('mods.clientOnlyFound', { count: clientOnly })}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={locked || busy !== null}
            onClick={() =>
              void run(
                'disable',
                () => window.sabakan.mods.disableClientOnly(id, false),
                (names) => ({
                  kind: 'success',
                  text: t('mods.disabledClientOnly'),
                  items: names
                })
              )
            }
          >
            {t('mods.disableClientOnly')}
          </Button>
        </div>
      )}

      {loadError && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(t, loadError)}
        </p>
      )}
      {list && !list.online && <p className="text-xs text-muted-foreground">{t('mods.offline')}</p>}

      {list && mods.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed p-10 text-center">
          <Download className="size-6 text-muted-foreground" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium">{t('mods.emptyTitle')}</p>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
            {t('mods.emptyBody')}
          </p>
        </div>
      ) : (
        <ul className="divide-y rounded-xl border bg-card" aria-busy={!list}>
          {!list && (
            <li className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              {t('mods.loading')}
            </li>
          )}
          {mods.map((mod) => (
            <ModRow
              key={mod.file}
              mod={mod}
              locked={locked}
              busy={busy !== null}
              onToggle={(enabled) =>
                void run(
                  'toggle',
                  () => window.sabakan.mods.setEnabled(id, mod.file, enabled),
                  () => null
                )
              }
              onRemove={() =>
                void run(
                  'remove',
                  () => window.sabakan.mods.remove(id, mod.file),
                  () => ({
                    kind: 'success',
                    text: t('mods.removed', { name: mod.name ?? mod.file })
                  })
                )
              }
            />
          ))}
        </ul>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">{t('mods.friendHint')}</p>
    </div>
  )
}

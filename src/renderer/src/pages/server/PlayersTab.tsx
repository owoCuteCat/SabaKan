import { useEffect, useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Ban, Crown, LoaderCircle, ShieldCheck, TriangleAlert, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Switch } from '@renderer/components/ui/switch'
import { errorMessage } from '@renderer/lib/errors'
import {
  isValidIp,
  isValidPlayerName,
  type AppError,
  type BanEntry,
  type ListedPlayer,
  type PlayerListChange,
  type PlayerListKind,
  type PlayerLists,
  type ServerSummary
} from '@shared/servers'

function Section({
  icon: Icon,
  title,
  hint,
  aside,
  children
}: {
  icon: LucideIcon
  title: string
  hint?: string
  aside?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          {hint && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{hint}</p>}
        </div>
        {aside}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  )
}

/** 名前の頭文字のアイコン（外部の画像サービスには問い合わせない） */
function Avatar({ name }: { name: string }): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-[11px] font-semibold text-muted-foreground uppercase"
    >
      {name.slice(0, 1)}
    </span>
  )
}

function EntryList({
  items,
  empty,
  disabled,
  onRemove
}: {
  items: { key: string; label: string; sub?: string }[]
  empty: string
  disabled: boolean
  onRemove(key: string): void
}): React.JSX.Element {
  const { t } = useTranslation()
  if (items.length === 0) return <p className="text-xs text-muted-foreground">{empty}</p>
  return (
    <ul className="divide-y rounded-lg border">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-3 py-1.5 pr-1.5 pl-3">
          <Avatar name={item.label} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">{item.label}</p>
            {item.sub && <p className="truncate text-xs text-muted-foreground">{item.sub}</p>}
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            disabled={disabled}
            aria-label={t('players.remove', { name: item.label })}
            title={t('players.remove', { name: item.label })}
            onClick={() => onRemove(item.key)}
          >
            <X aria-hidden="true" />
          </Button>
        </li>
      ))}
    </ul>
  )
}

function AddForm({
  kind,
  disabled,
  withReason,
  submitLabel,
  onSubmit
}: {
  kind: 'name' | 'ip'
  disabled: boolean
  withReason?: boolean
  submitLabel: string
  /** 失敗したらエラーを返す */
  onSubmit(target: string, reason: string): Promise<AppError | null>
}): React.JSX.Element {
  const { t } = useTranslation()
  const [target, setTarget] = useState('')
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    const value = target.trim()
    if (!value) return
    const valid = kind === 'ip' ? isValidIp(value) : isValidPlayerName(value)
    if (!valid) {
      setError(kind === 'ip' ? t('players.invalidIp') : t('players.invalidName'))
      return
    }
    setPending(true)
    setError(null)
    const failure = await onSubmit(value, reason.trim())
    setPending(false)
    if (failure) {
      setError(errorMessage(t, failure))
    } else {
      setTarget('')
      setReason('')
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="mt-3">
      <div className="flex gap-2">
        <Input
          value={target}
          disabled={disabled || pending}
          maxLength={kind === 'ip' ? 39 : 16}
          spellCheck={false}
          autoComplete="off"
          placeholder={kind === 'ip' ? t('players.ipPlaceholder') : t('players.namePlaceholder')}
          aria-label={kind === 'ip' ? t('players.ipPlaceholder') : t('players.namePlaceholder')}
          aria-invalid={Boolean(error)}
          onChange={(e) => {
            setTarget(e.target.value)
            setError(null)
          }}
          className="w-48"
        />
        {withReason && (
          <Input
            value={reason}
            disabled={disabled || pending}
            maxLength={200}
            placeholder={t('players.reasonPlaceholder')}
            aria-label={t('players.reasonPlaceholder')}
            onChange={(e) => setReason(e.target.value)}
            className="min-w-0 flex-1"
          />
        )}
        <Button type="submit" variant="outline" disabled={disabled || pending || !target.trim()}>
          {pending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
          {submitLabel}
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

const playerItems = (players: ListedPlayer[]): { key: string; label: string }[] =>
  players.map((p) => ({ key: p.name, label: p.name }))

export function PlayersTab({ server }: { server: ServerSummary }): React.JSX.Element {
  const { t } = useTranslation()
  const id = server.meta.id
  const [lists, setLists] = useState<PlayerLists | null>(null)
  const [loadError, setLoadError] = useState<AppError | null>(null)
  const [actionError, setActionError] = useState<AppError | null>(null)
  const [pending, setPending] = useState(false)
  const busy = server.state === 'starting' || server.state === 'stopping'

  // 開いたとき・状態が変わったときに読み直す（ゲーム内のコマンドで変わることもあるため）
  useEffect(() => {
    let cancelled = false
    void window.sabakan.players.get(id).then((result) => {
      if (cancelled) return
      if (result.ok) {
        setLists(result.value)
        setLoadError(null)
      } else {
        setLoadError(result.error)
      }
    })
    return () => {
      cancelled = true
    }
  }, [id, server.state])

  if (loadError) {
    return (
      <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
        <TriangleAlert className="size-4" aria-hidden="true" />
        {errorMessage(t, loadError)}
      </p>
    )
  }
  if (!lists) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        {t('players.loading')}
      </p>
    )
  }

  const disabled = busy || pending

  async function change(changeRequest: PlayerListChange): Promise<AppError | null> {
    setPending(true)
    setActionError(null)
    const result = await window.sabakan.players.change(id, changeRequest)
    setPending(false)
    if (!result.ok) return result.error
    setLists(result.value)
    return null
  }

  const add =
    (list: PlayerListKind) =>
    (target: string, reason: string): Promise<AppError | null> =>
      change({ list, action: 'add', target, reason: reason || undefined })

  const remove = (list: PlayerListKind) => (target: string) => {
    void change({ list, action: 'remove', target }).then((error) => error && setActionError(error))
  }

  async function toggleWhitelist(enabled: boolean): Promise<void> {
    setPending(true)
    setActionError(null)
    const result = await window.sabakan.players.setWhitelist(id, enabled)
    setPending(false)
    if (result.ok) setLists(result.value)
    else setActionError(result.error)
  }

  const banItems = (
    bans: BanEntry[],
    by: 'name' | 'ip'
  ): { key: string; label: string; sub: string }[] =>
    bans.map((b) => ({
      key: (by === 'ip' ? b.ip : b.name) ?? '',
      label: (by === 'ip' ? b.ip : b.name) ?? '',
      sub: b.reason || t('players.noReason')
    }))

  return (
    <div className="space-y-4 pb-2">
      {(busy || server.state === 'running' || !lists.onlineMode) && (
        <p className="rounded-xl bg-muted px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          {busy
            ? t('players.busy')
            : server.state === 'running'
              ? t('players.runningNote')
              : t('players.offlineNote')}
        </p>
      )}
      {actionError && (
        <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
          {errorMessage(t, actionError)}
        </p>
      )}

      <Section
        icon={ShieldCheck}
        title={t('players.whitelistTitle')}
        hint={lists.whitelistEnabled ? t('players.whitelistOn') : t('players.whitelistOff')}
        aside={
          <Switch
            checked={lists.whitelistEnabled}
            disabled={disabled}
            aria-label={t('players.whitelistTitle')}
            onCheckedChange={(checked) => void toggleWhitelist(checked)}
          />
        }
      >
        <EntryList
          items={playerItems(lists.whitelist)}
          empty={t('players.whitelistEmpty')}
          disabled={disabled}
          onRemove={remove('whitelist')}
        />
        <AddForm
          kind="name"
          disabled={busy}
          submitLabel={t('players.add')}
          onSubmit={add('whitelist')}
        />
      </Section>

      <Section icon={Crown} title={t('players.opsTitle')} hint={t('players.opsHint')}>
        <EntryList
          items={playerItems(lists.ops)}
          empty={t('players.opsEmpty')}
          disabled={disabled}
          onRemove={remove('ops')}
        />
        <AddForm kind="name" disabled={busy} submitLabel={t('players.add')} onSubmit={add('ops')} />
      </Section>

      <Section icon={Ban} title={t('players.bansTitle')} hint={t('players.bansHint')}>
        <EntryList
          items={banItems(lists.bannedPlayers, 'name')}
          empty={t('players.bansEmpty')}
          disabled={disabled}
          onRemove={remove('bannedPlayers')}
        />
        <AddForm
          kind="name"
          withReason
          disabled={busy}
          submitLabel={t('players.ban')}
          onSubmit={add('bannedPlayers')}
        />

        <h3 className="mt-6 mb-2 text-xs font-medium text-muted-foreground">
          {t('players.ipBansTitle')}
        </h3>
        <EntryList
          items={banItems(lists.bannedIps, 'ip')}
          empty={t('players.ipBansEmpty')}
          disabled={disabled}
          onRemove={remove('bannedIps')}
        />
        <AddForm
          kind="ip"
          withReason
          disabled={busy}
          submitLabel={t('players.ban')}
          onSubmit={add('bannedIps')}
        />
      </Section>
    </div>
  )
}

import { useState } from 'react'
import {
  Check,
  CircleCheck,
  CircleX,
  Copy,
  ExternalLink,
  Globe,
  LoaderCircle,
  RefreshCw,
  Send,
  TriangleAlert,
  Wifi
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { errorMessage } from '@renderer/lib/errors'
import { useServersStore } from '@renderer/stores/servers'
import { isValidShareAddress, SHARE_METHODS, type ShareMethod } from '@shared/connection'
import { formatAddress, isLoaderType, type AppError, type ServerSummary } from '@shared/servers'

const selectedItem =
  'data-[state=on]:bg-primary-soft data-[state=on]:text-primary data-[state=on]:font-medium'

export function CopyButton({
  text,
  label,
  variant = 'default'
}: {
  text: string
  label?: string
  variant?: 'default' | 'outline'
}): React.JSX.Element {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  return (
    <Button
      size="sm"
      variant={variant}
      onClick={async () => {
        await window.sabakan.app.copyText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {copied ? t('server.copied') : (label ?? t('server.copy'))}
    </Button>
  )
}

function AddressRow({ address }: { address: string }): React.JSX.Element {
  return (
    <div className="flex items-center gap-3">
      <code className="selectable min-w-0 flex-1 truncate font-mono text-base">{address}</code>
      <CopyButton text={address} />
    </div>
  )
}

/** 外から本当につながるかを確かめる */
function ReachCheck({ server }: { server: ServerSummary }): React.JSX.Element {
  const { t } = useTranslation()
  const reach = server.connection.reach
  const running = server.state === 'running'
  return (
    <div className="mt-3 rounded-lg bg-muted p-3">
      <div className="flex items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          disabled={!running || reach === 'checking'}
          onClick={() => void window.sabakan.servers.checkReach(server.meta.id)}
        >
          {reach === 'checking' ? (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          ) : (
            <Globe aria-hidden="true" />
          )}
          {t('share.reach.check')}
        </Button>
        <p className="min-w-0 flex-1 text-xs" aria-live="polite">
          {!running && (
            <span className="text-muted-foreground">{t('share.reach.needsRunning')}</span>
          )}
          {running && reach === 'ok' && (
            <span className="flex items-center gap-1.5 text-success">
              <CircleCheck className="size-3.5" aria-hidden="true" />
              {t('share.reach.ok')}
            </span>
          )}
          {running && reach === 'unreachable' && (
            <span className="flex items-center gap-1.5 text-destructive">
              <CircleX className="size-3.5" aria-hidden="true" />
              {t('share.reach.unreachable')}
            </span>
          )}
          {running && reach === 'error' && (
            <span className="text-muted-foreground">{t('share.reach.error')}</span>
          )}
        </p>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        {t('share.reach.note')}
      </p>
    </div>
  )
}

function UpnpBody({
  server,
  onUsePlayit
}: {
  server: ServerSummary
  onUsePlayit(): void
}): React.JSX.Element {
  const { t } = useTranslation()
  const c = server.connection
  return (
    <div className="space-y-2">
      {c.phase === 'idle' && (
        <p className="text-xs leading-relaxed text-muted-foreground">{t('share.upnp.idle')}</p>
      )}
      {c.phase === 'working' && (
        <p className="flex items-center gap-2 text-sm">
          <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden="true" />
          {t('share.upnp.working')}
        </p>
      )}
      {c.phase === 'ready' && c.address && (
        <>
          <AddressRow address={c.address} />
          <ReachCheck server={server} />
        </>
      )}
      {c.phase === 'failed' && c.error && (
        <div className="rounded-lg border border-warning/40 p-3">
          <p className="flex items-center gap-2 text-sm font-medium">
            <TriangleAlert className="size-4 shrink-0 text-warning" aria-hidden="true" />
            {t(`share.upnp.errors.${c.error}`)}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t('share.upnp.tryPlayit')}
          </p>
          <Button variant="outline" size="sm" className="mt-2" onClick={onUsePlayit}>
            {t('share.upnp.usePlayit')}
          </Button>
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-muted-foreground">{t('share.upnp.privacy')}</p>
    </div>
  )
}

function PlayitBody({ server }: { server: ServerSummary }): React.JSX.Element {
  const { t } = useTranslation()
  const id = server.meta.id
  const saved = server.meta.playitAddress
  const [editing, setEditing] = useState(false)
  const [input, setInput] = useState(saved ?? '')
  const [error, setError] = useState<string | null>(null)
  const running = server.state === 'running'

  async function save(): Promise<void> {
    const value = input.trim().toLowerCase()
    if (!isValidShareAddress(value)) {
      setError(t('share.playit.invalid'))
      return
    }
    const result = await window.sabakan.servers.updateOptions(id, { playitAddress: value })
    if (!result.ok) setError(errorMessage(t, result.error))
    else {
      setError(null)
      setEditing(false)
    }
  }

  if (saved && !editing) {
    return (
      <div className="space-y-2">
        <AddressRow address={saved} />
        {running && server.connection.playitRunning === false && (
          <div className="flex items-start gap-2 rounded-lg border border-warning/40 p-3 text-xs">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
            <p className="min-w-0 flex-1 leading-relaxed">{t('share.playit.notRunning')}</p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void window.sabakan.servers.refreshPlayit(id)}
            >
              <RefreshCw aria-hidden="true" />
              {t('share.playit.recheck')}
            </Button>
          </div>
        )}
        <ReachCheck server={server} />
        <button
          type="button"
          className="text-xs text-primary underline-offset-4 hover:underline"
          onClick={() => {
            setInput(saved)
            setEditing(true)
          }}
        >
          {t('share.playit.change')}
        </button>
      </div>
    )
  }

  const steps = [
    {
      text: t('share.playit.step1'),
      action: (
        <Button
          variant="outline"
          size="sm"
          onClick={() => void window.sabakan.app.openExternal({ kind: 'playitDownload' })}
        >
          <ExternalLink aria-hidden="true" />
          {t('share.playit.openDownload')}
        </Button>
      )
    },
    { text: t('share.playit.step2') },
    {
      text: t('share.playit.step3', { port: server.port }),
      action: (
        <Button
          variant="outline"
          size="sm"
          onClick={() => void window.sabakan.app.openExternal({ kind: 'playitTunnels' })}
        >
          <ExternalLink aria-hidden="true" />
          {t('share.playit.openTunnels')}
        </Button>
      )
    }
  ]
  return (
    <div>
      <ol className="space-y-2.5">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-2.5 text-xs leading-relaxed">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[11px] font-medium text-primary">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p>{step.text}</p>
              {step.action && <div className="mt-1.5">{step.action}</div>}
            </div>
          </li>
        ))}
        <li className="flex gap-2.5 text-xs leading-relaxed">
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[11px] font-medium text-primary">
            4
          </span>
          <div className="min-w-0 flex-1">
            <label htmlFor={`playit-${id}`}>{t('share.playit.step4')}</label>
            <div className="mt-1.5 flex gap-2">
              <Input
                id={`playit-${id}`}
                value={input}
                placeholder="example.joinmc.link"
                className="h-8 font-mono text-sm"
                aria-invalid={!!error}
                onChange={(e) => {
                  setInput(e.target.value)
                  setError(null)
                }}
                onKeyDown={(e) => e.key === 'Enter' && void save()}
              />
              <Button size="sm" onClick={() => void save()} disabled={!input.trim()}>
                {t('share.playit.save')}
              </Button>
              {saved && (
                <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
                  {t('common.cancel')}
                </Button>
              )}
            </div>
            {error && (
              <p role="alert" className="mt-1 text-destructive">
                {error}
              </p>
            )}
          </div>
        </li>
      </ol>
      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        {t('share.playit.note')}
      </p>
    </div>
  )
}

/** 友達に送る文（アドレス・バージョン・Mod の案内） */
function friendMessage(
  t: ReturnType<typeof useTranslation>['t'],
  server: ServerSummary,
  address: string
): string {
  const lines = [
    t('share.message.header', { name: server.meta.name }),
    t('share.message.address', { address }),
    t('share.message.version', {
      version: `${t(`types.${server.meta.type}`)} ${server.meta.mcVersion}`
    })
  ]
  if (isLoaderType(server.meta.type)) lines.push(t('share.message.mods'))
  return lines.join('\n')
}

/** 友達を招待（同じ LAN ＋ 家の外） */
export function ShareCard({ server }: { server: ServerSummary }): React.JSX.Element {
  const { t } = useTranslation()
  const lanAddresses = useServersStore((s) => s.system?.lanAddresses ?? [])
  const [error, setError] = useState<AppError | null>(null)
  const method = server.meta.share ?? 'off'
  const lanAddress = lanAddresses[0] ? formatAddress(lanAddresses[0], server.port) : null
  const publicAddress =
    method === 'playit'
      ? server.meta.playitAddress
      : server.connection.phase === 'ready'
        ? server.connection.address
        : undefined
  const messageAddress = publicAddress ?? lanAddress

  async function setMethod(next: ShareMethod): Promise<void> {
    const result = await window.sabakan.servers.updateOptions(server.meta.id, { share: next })
    setError(result.ok ? null : result.error)
  }

  return (
    <section className="col-span-2 rounded-xl border bg-card p-5">
      <h2 className="mb-3 flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Wifi className="size-3.5" aria-hidden="true" />
        {t('server.invite')}
      </h2>
      <div className="grid grid-cols-2 gap-6">
        <div>
          <p className="mb-2 text-sm font-medium">{t('share.lanTitle')}</p>
          {lanAddress ? (
            <AddressRow address={lanAddress} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('server.noLan')}</p>
          )}
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {t('share.lanHint', { local: formatAddress('localhost', server.port) })}
          </p>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium">{t('share.outsideTitle')}</p>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={method}
            aria-label={t('share.outsideTitle')}
            onValueChange={(value) => value && void setMethod(value as ShareMethod)}
            className="mb-3"
          >
            {SHARE_METHODS.map((m) => (
              <ToggleGroupItem key={m} value={m} className={selectedItem}>
                {t(`share.methods.${m}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {error && (
            <p role="alert" className="mb-2 text-xs text-destructive">
              {errorMessage(t, error)}
            </p>
          )}
          {method === 'off' && (
            <p className="text-xs leading-relaxed text-muted-foreground">{t('share.offHint')}</p>
          )}
          {method === 'upnp' && (
            <UpnpBody server={server} onUsePlayit={() => void setMethod('playit')} />
          )}
          {method === 'playit' && <PlayitBody server={server} />}
        </div>
      </div>

      {messageAddress && (
        <div className="mt-4 flex items-center gap-3 border-t pt-4">
          <Send className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
            {t('share.message.hint')}
          </p>
          <CopyButton
            variant="outline"
            text={friendMessage(t, server, messageAddress)}
            label={t('share.message.copy')}
          />
        </div>
      )}
    </section>
  )
}

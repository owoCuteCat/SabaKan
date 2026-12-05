import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, LoaderCircle, Lock, RotateCcw, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@renderer/components/ui/select'
import { Slider } from '@renderer/components/ui/slider'
import { Switch } from '@renderer/components/ui/switch'
import { errorMessage } from '@renderer/lib/errors'
import { formatGB } from '@renderer/lib/format'
import { cn } from '@renderer/lib/utils'
import { useServersStore } from '@renderer/stores/servers'
import {
  MEMORY_STEP_MB,
  memoryLimits,
  SERVER_NAME_MAX,
  type AppError,
  type ServerSettings,
  type ServerSettingsPatch,
  type ServerSummary
} from '@shared/servers'

type Group = 'game' | 'world' | 'network'
type FieldKey =
  | 'motd'
  | 'difficulty'
  | 'gamemode'
  | 'max-players'
  | 'hardcore'
  | 'pvp'
  | 'allow-flight'
  | 'enable-command-block'
  | 'level-seed'
  | 'spawn-protection'
  | 'view-distance'
  | 'simulation-distance'
  | 'server-port'
  | 'online-mode'
type Choice =
  'peaceful' | 'easy' | 'normal' | 'hard' | 'survival' | 'creative' | 'adventure' | 'spectator'

interface FieldDef {
  key: FieldKey
  kind: 'text' | 'number' | 'switch' | 'select'
  group: Group
  /** ファイルになくても出す（どのバージョンにもある項目）。ほかはファイルにあるときだけ出す */
  always?: boolean
  /** ファイルにないときの値（Minecraft の初期値） */
  fallback: string
  options?: Choice[]
  min?: number
  max?: number
}

const FIELDS: FieldDef[] = [
  { key: 'motd', kind: 'text', group: 'game', always: true, fallback: 'A Minecraft Server' },
  {
    key: 'difficulty',
    kind: 'select',
    group: 'game',
    always: true,
    fallback: 'easy',
    options: ['peaceful', 'easy', 'normal', 'hard']
  },
  {
    key: 'gamemode',
    kind: 'select',
    group: 'game',
    always: true,
    fallback: 'survival',
    options: ['survival', 'creative', 'adventure', 'spectator']
  },
  {
    key: 'max-players',
    kind: 'number',
    group: 'game',
    always: true,
    fallback: '20',
    min: 1,
    max: 10000
  },
  { key: 'hardcore', kind: 'switch', group: 'game', always: true, fallback: 'false' },
  { key: 'pvp', kind: 'switch', group: 'game', fallback: 'true' },
  { key: 'allow-flight', kind: 'switch', group: 'game', always: true, fallback: 'false' },
  { key: 'enable-command-block', kind: 'switch', group: 'game', fallback: 'false' },
  { key: 'level-seed', kind: 'text', group: 'world', always: true, fallback: '' },
  {
    key: 'spawn-protection',
    kind: 'number',
    group: 'world',
    always: true,
    fallback: '16',
    min: 0,
    max: 10000
  },
  {
    key: 'view-distance',
    kind: 'number',
    group: 'world',
    always: true,
    fallback: '10',
    min: 2,
    max: 32
  },
  { key: 'simulation-distance', kind: 'number', group: 'world', fallback: '10', min: 2, max: 32 },
  {
    key: 'server-port',
    kind: 'number',
    group: 'network',
    always: true,
    fallback: '25565',
    min: 1,
    max: 65535
  },
  { key: 'online-mode', kind: 'switch', group: 'network', always: true, fallback: 'true' }
]
const FIELD_KEYS = new Set<string>(FIELDS.map((f) => f.key))
/** プレイヤータブで切り替える項目（ここでは出さない） */
const HIDDEN_KEYS = new Set(['white-list', 'enforce-whitelist'])
const GROUPS: Group[] = ['game', 'world', 'network']

function Section({
  title,
  children,
  aside
}: {
  title: string
  children: React.ReactNode
  aside?: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="rounded-xl border bg-card">
      <div className="flex items-center gap-3 px-5 pt-4 pb-1">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside && <div className="ml-auto">{aside}</div>}
      </div>
      <div className="divide-y px-5">{children}</div>
    </section>
  )
}

function Row({
  id,
  label,
  hint,
  error,
  children
}: {
  id: string
  label: string
  hint?: React.ReactNode
  error?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-start gap-6 py-3.5">
      <div className="min-w-0 flex-1 pt-1.5">
        <Label htmlFor={id}>{label}</Label>
        {hint && (
          <div id={`${id}-hint`} className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {hint}
          </div>
        )}
        {error && (
          <p role="alert" className="mt-1 text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
      <div className="flex w-64 shrink-0 justify-end">{children}</div>
    </div>
  )
}

export function SettingsTab({ server }: { server: ServerSummary }): React.JSX.Element {
  const { t } = useTranslation()
  const id = server.meta.id
  const stopped = server.state === 'stopped'
  const totalMemoryMB = useServersStore((s) => s.system?.totalMemoryMB ?? 8192)
  const limits = useMemo(() => memoryLimits(totalMemoryMB), [totalMemoryMB])

  const [settings, setSettings] = useState<ServerSettings | null>(null)
  const [loadError, setLoadError] = useState<AppError | null>(null)
  const [changes, setChanges] = useState<Record<string, string>>({})
  const [name, setName] = useState<string | null>(null)
  const [memoryMB, setMemoryMB] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<AppError | null>(null)
  const [saved, setSaved] = useState(false)
  const [showAll, setShowAll] = useState(false)

  // 開いたとき・サーバーが止まったときに読み直す（初回起動で項目が増えるため）
  useEffect(() => {
    let cancelled = false
    void window.sabakan.servers.getSettings(id).then((result) => {
      if (cancelled) return
      if (result.ok) {
        setSettings(result.value)
        setLoadError(null)
      } else {
        setLoadError(result.error)
      }
    })
    return () => {
      cancelled = true
    }
  }, [id, stopped])

  const fileProps = useMemo(() => new Map(settings?.properties), [settings])

  if (loadError) {
    return (
      <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
        <TriangleAlert className="size-4" aria-hidden="true" />
        {errorMessage(t, loadError)}
      </p>
    )
  }
  if (!settings) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        {t('serverSettings.loading')}
      </p>
    )
  }

  const editable = stopped && !saving
  const valueOf = (def: FieldDef): string =>
    changes[def.key] ?? fileProps.get(def.key) ?? def.fallback
  const setValue = (key: string, value: string, original: string): void => {
    setSaved(false)
    setChanges((current) => {
      const next = { ...current }
      if (value === original) delete next[key]
      else next[key] = value
      return next
    })
  }

  const visible = FIELDS.filter((f) => f.always || fileProps.has(f.key))
  const advancedKeys = [...fileProps.keys()].filter(
    (k) => !FIELD_KEYS.has(k) && !HIDDEN_KEYS.has(k)
  )

  const rangeError = (def: FieldDef): string | undefined => {
    if (def.kind !== 'number') return undefined
    const value = valueOf(def)
    const n = Number(value)
    if (/^\d+$/.test(value) && n >= def.min! && n <= def.max!) return undefined
    return t('serverSettings.rangeError', { min: def.min, max: def.max })
  }
  const nameError = name !== null && !name.trim() ? t('serverSettings.nameRequired') : undefined
  const hasErrors = Boolean(nameError) || visible.some((def) => rangeError(def))
  const dirty = Object.keys(changes).length > 0 || name !== null || memoryMB !== null

  function reset(): void {
    setChanges({})
    setName(null)
    setMemoryMB(null)
    setSaveError(null)
  }

  async function save(): Promise<void> {
    const patch: ServerSettingsPatch = {}
    if (name !== null) patch.name = name.trim()
    if (memoryMB !== null) patch.memoryMB = memoryMB
    if (Object.keys(changes).length > 0) patch.properties = changes
    setSaving(true)
    setSaveError(null)
    const result = await window.sabakan.servers.updateSettings(id, patch)
    setSaving(false)
    if (result.ok) {
      setSettings(result.value)
      reset()
      setSaved(true)
    } else {
      setSaveError(result.error)
    }
  }

  function renderControl(def: FieldDef): React.JSX.Element {
    const fieldId = `prop-${def.key}`
    const value = valueOf(def)
    const original = fileProps.get(def.key) ?? def.fallback
    const describedBy = `${fieldId}-hint`
    switch (def.kind) {
      case 'switch':
        return (
          <Switch
            id={fieldId}
            checked={value === 'true'}
            disabled={!editable}
            aria-describedby={describedBy}
            onCheckedChange={(checked) => setValue(def.key, String(checked), original)}
            className="mt-1.5"
          />
        )
      case 'select':
        return (
          <Select
            value={value}
            disabled={!editable}
            onValueChange={(v) => setValue(def.key, v, original)}
          >
            <SelectTrigger id={fieldId} className="w-48" aria-describedby={describedBy}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {def.options!.map((option) => (
                <SelectItem key={option} value={option}>
                  {t(`serverSettings.choices.${option}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      default:
        return (
          <Input
            id={fieldId}
            value={value}
            disabled={!editable}
            inputMode={def.kind === 'number' ? 'numeric' : undefined}
            spellCheck={false}
            aria-describedby={describedBy}
            aria-invalid={Boolean(rangeError(def))}
            maxLength={def.kind === 'number' ? 5 : 200}
            onChange={(e) => setValue(def.key, e.target.value, original)}
            className={def.kind === 'number' ? 'w-28 text-right tabular-nums' : 'w-64'}
          />
        )
    }
  }

  function hintFor(def: FieldDef): React.ReactNode {
    const hint: string = t(`serverSettings.fields.${def.key}.hint`)
    if (def.key === 'level-seed' && settings?.hasWorld) {
      return (
        <>
          {hint}
          <span className="mt-1 block text-warning">{t('serverSettings.seedLocked')}</span>
        </>
      )
    }
    if (def.key === 'online-mode' && valueOf(def) === 'false') {
      return <span className="text-warning">{t('serverSettings.onlineModeWarning')}</span>
    }
    return hint || undefined
  }

  const shownMemory = memoryMB ?? settings.memoryMB

  return (
    <div className="space-y-4 pb-2">
      {!stopped && (
        <div className="flex gap-3 rounded-xl bg-muted p-4">
          <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium">{t('serverSettings.lockedTitle')}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t('serverSettings.lockedBody')}</p>
          </div>
        </div>
      )}
      {stopped && !server.meta.lastStartedAt && (
        <p className="rounded-xl bg-primary-soft px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          {t('serverSettings.firstStartHint')}
        </p>
      )}

      <Section title={t('serverSettings.groups.server')}>
        <Row
          id="setting-name"
          label={t('serverSettings.nameLabel')}
          hint={t('serverSettings.nameHint')}
          error={nameError}
        >
          <Input
            id="setting-name"
            value={name ?? settings.name}
            maxLength={SERVER_NAME_MAX}
            disabled={!editable}
            aria-invalid={Boolean(nameError)}
            onChange={(e) => {
              setSaved(false)
              setName(e.target.value === settings.name ? null : e.target.value)
            }}
            className="w-64"
          />
        </Row>
        <Row
          id="setting-memory"
          label={t('serverSettings.memoryLabel')}
          hint={t('serverSettings.memoryHint', { total: formatGB(totalMemoryMB) })}
        >
          <div className="flex w-64 items-center gap-3 pt-1.5">
            <Slider
              id="setting-memory"
              value={[shownMemory]}
              min={limits.min}
              max={Math.max(limits.max, settings.memoryMB)}
              step={MEMORY_STEP_MB}
              disabled={!editable}
              aria-label={t('serverSettings.memoryLabel')}
              onValueChange={([mb]) => {
                setSaved(false)
                setMemoryMB(mb === settings.memoryMB ? null : mb)
              }}
            />
            <span className="w-14 shrink-0 text-right text-sm font-medium tabular-nums">
              {formatGB(shownMemory)}
            </span>
          </div>
        </Row>
      </Section>

      {GROUPS.map((group) => (
        <Section key={group} title={t(`serverSettings.groups.${group}`)}>
          {visible
            .filter((def) => def.group === group)
            .map((def) => (
              <Row
                key={def.key}
                id={`prop-${def.key}`}
                label={t(`serverSettings.fields.${def.key}.label`)}
                hint={hintFor(def)}
                error={rangeError(def)}
              >
                {renderControl(def)}
              </Row>
            ))}
        </Section>
      ))}

      {advancedKeys.length > 0 && (
        <Section
          title={t('serverSettings.groups.advanced')}
          aside={
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll
                ? t('serverSettings.hideAll')
                : t('serverSettings.showAll', { count: advancedKeys.length })}
              <ChevronDown
                className={cn('transition-transform', showAll && 'rotate-180')}
                aria-hidden="true"
              />
            </Button>
          }
        >
          {showAll ? (
            <>
              <p className="py-3 text-xs text-muted-foreground">
                {t('serverSettings.advancedHint')}
              </p>
              {advancedKeys.map((key) => {
                const original = fileProps.get(key) ?? ''
                return (
                  <div key={key} className="flex items-center gap-6 py-2">
                    <Label
                      htmlFor={`adv-${key}`}
                      className="min-w-0 flex-1 truncate font-mono text-xs font-normal"
                    >
                      {key}
                    </Label>
                    <Input
                      id={`adv-${key}`}
                      value={changes[key] ?? original}
                      disabled={!editable}
                      spellCheck={false}
                      maxLength={1000}
                      onChange={(e) => setValue(key, e.target.value, original)}
                      className="h-8 w-64 font-mono text-xs"
                    />
                  </div>
                )
              })}
            </>
          ) : (
            <p className="pt-1 pb-4 text-xs text-muted-foreground">
              {t('serverSettings.advancedHint')}
            </p>
          )}
        </Section>
      )}

      {(dirty || saved || saveError) && (
        <div className="sticky bottom-0 -mx-1 flex items-center gap-3 rounded-xl border bg-background/95 px-4 py-3 shadow-sm backdrop-blur">
          {saveError ? (
            <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
              <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
              {errorMessage(t, saveError)}
            </p>
          ) : dirty ? (
            <p className="text-sm">{t('serverSettings.unsaved')}</p>
          ) : (
            <p role="status" className="flex items-center gap-2 text-sm text-success">
              <Check className="size-4" aria-hidden="true" />
              {t('serverSettings.saved')}
            </p>
          )}
          {dirty && (
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" onClick={reset} disabled={saving}>
                <RotateCcw aria-hidden="true" />
                {t('serverSettings.reset')}
              </Button>
              <Button onClick={() => void save()} disabled={!editable || hasErrors}>
                {saving && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                {t('serverSettings.save')}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

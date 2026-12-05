import type { LucideIcon } from 'lucide-react'
import {
  Box,
  Check,
  CircleCheck,
  CircleHelp,
  ExternalLink,
  Feather,
  Flame,
  Hammer,
  LoaderCircle,
  PackageOpen,
  RotateCw,
  TriangleAlert
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'
import { Progress } from '@renderer/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@renderer/components/ui/select'
import { Slider } from '@renderer/components/ui/slider'
import { formatGB, formatMB } from '@renderer/lib/format'
import { cn } from '@renderer/lib/utils'
import {
  AVAILABLE_SERVER_TYPES,
  isLoaderType,
  MEMORY_STEP_MB,
  SERVER_NAME_MAX,
  SERVER_TYPES,
  type CreateProgress,
  type CreateStep,
  type GameVersion,
  type ServerType
} from '@shared/servers'
import { Field } from './Field'

const TYPE_ICONS: Record<ServerType, LucideIcon> = {
  vanilla: Box,
  fabric: Feather,
  forge: Hammer,
  neoforge: Flame
}

export function TypeStep({
  value,
  onChange,
  onModpack,
  modpackLoading,
  modpackError
}: {
  value: ServerType
  onChange(type: ServerType): void
  onModpack(): void
  modpackLoading: boolean
  modpackError: string | null
}): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <>
      <div role="radiogroup" aria-label={t('create.typeTitle')} className="grid grid-cols-2 gap-3">
        {SERVER_TYPES.map((id) => {
          const Icon = TYPE_ICONS[id]
          const available = AVAILABLE_SERVER_TYPES.includes(id)
          const selected = value === id
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-disabled={!available}
              onClick={() => available && onChange(id)}
              className={cn(
                'flex items-start gap-3 rounded-xl border bg-card p-4 text-left transition-colors outline-none',
                'focus-visible:ring-3 focus-visible:ring-ring/40',
                available ? 'hover:border-primary/50' : 'cursor-default',
                selected && 'border-primary ring-1 ring-primary'
              )}
            >
              <span
                className={cn(
                  'flex size-9 shrink-0 items-center justify-center rounded-lg',
                  available ? 'bg-primary-soft text-primary' : 'bg-muted text-muted-foreground'
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span
                    className={cn('text-sm font-medium', !available && 'text-muted-foreground')}
                  >
                    {t(`types.${id}`)}
                  </span>
                  {!available && (
                    <Badge variant="secondary" className="text-[11px] font-normal">
                      {t('create.comingSoon')}
                    </Badge>
                  )}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                  {t(`create.${id}Desc`)}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      <div className="mt-4 flex gap-3 rounded-xl bg-muted p-4">
        <CircleHelp className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <p className="text-sm font-medium">{t('create.helpTitle')}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t('create.helpBody')}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-3 rounded-xl border border-dashed p-4">
        <PackageOpen className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{t('create.modpackTitle')}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {t('create.modpackBody')}
          </p>
          {modpackError && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {modpackError}
            </p>
          )}
        </div>
        <Button variant="outline" size="sm" disabled={modpackLoading} onClick={onModpack}>
          {modpackLoading && <LoaderCircle className="animate-spin" aria-hidden="true" />}
          {t('create.modpackButton')}
        </Button>
      </div>
    </>
  )
}

export function VersionStep({
  type,
  versions,
  loadError,
  value,
  onChange,
  onRetry
}: {
  type: ServerType
  versions: GameVersion[] | null
  loadError: string | null
  value: string
  onChange(version: string): void
  onRetry(): void
}): React.JSX.Element {
  const { t } = useTranslation()

  if (loadError) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-card p-4">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        <div className="flex-1">
          <p className="text-sm">{loadError}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
            <RotateCw aria-hidden="true" />
            {t('common.retry')}
          </Button>
        </div>
      </div>
    )
  }

  if (!versions) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        {t('create.loadingVersions')}
      </p>
    )
  }

  const loader = isLoaderType(type) ? t(`types.${type}`) : null
  const selected = versions.find((v) => v.id === value)

  return (
    <div className="space-y-5">
      <Field label={t('create.versionLabel')} htmlFor="mc-version" hint={t('create.versionHint')}>
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger id="mc-version" className="w-72" aria-describedby="mc-version-hint">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-80">
            {versions.map((v, i) => (
              <SelectItem key={v.id} value={v.id}>
                {v.id}
                {i === 0 && (
                  <span className="text-xs text-muted-foreground">{t('create.latest')}</span>
                )}
                {v.loaderBeta && <span className="text-xs text-warning">{t('create.beta')}</span>}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      {loader && selected?.loaderVersion && (
        <div className="max-w-xl rounded-xl bg-muted p-4">
          <p className="text-sm">
            {t('create.loaderVersion', { loader, version: selected.loaderVersion })}
            {selected.loaderBeta && (
              <Badge variant="outline" className="ml-2 border-warning/50 text-[11px] text-warning">
                {t('create.beta')}
              </Badge>
            )}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {selected.loaderBeta
              ? t('create.loaderBetaHint', { loader })
              : t('create.loaderHint', { loader })}
          </p>
        </div>
      )}
    </div>
  )
}

export interface DetailsValues {
  name: string
  ownerName: string
  whitelist: boolean
  memoryMB: number
}

export type DetailsErrors = Partial<Record<'name' | 'ownerName', string>>

export function DetailsStep({
  values,
  errors,
  memory,
  totalMemoryMB,
  onChange
}: {
  values: DetailsValues
  errors: DetailsErrors
  memory: { min: number; max: number; recommended: number }
  totalMemoryMB: number
  onChange(patch: Partial<DetailsValues>): void
}): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="space-y-6">
      <Field label={t('create.nameLabel')} htmlFor="server-name" error={errors.name}>
        <Input
          id="server-name"
          value={values.name}
          maxLength={SERVER_NAME_MAX}
          aria-invalid={Boolean(errors.name)}
          onChange={(e) => onChange({ name: e.target.value })}
          className="max-w-sm"
        />
      </Field>

      <Field
        label={t('create.ownerLabel')}
        htmlFor="owner-name"
        hint={t('create.ownerHint')}
        error={errors.ownerName}
      >
        <Input
          id="owner-name"
          value={values.ownerName}
          maxLength={16}
          placeholder="Steve"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={Boolean(errors.ownerName)}
          aria-describedby="owner-name-hint"
          onChange={(e) => onChange({ ownerName: e.target.value })}
          className="max-w-sm"
        />
      </Field>

      <div className="flex items-start gap-3">
        <Checkbox
          id="whitelist"
          checked={values.whitelist}
          onCheckedChange={(checked) => onChange({ whitelist: checked === true })}
          className="mt-0.5"
        />
        <div className="space-y-1">
          <Label htmlFor="whitelist">{t('create.whitelistLabel')}</Label>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t('create.whitelistHint')}
          </p>
        </div>
      </div>

      <Field
        label={t('create.memoryLabel')}
        hint={t('create.memoryHint', {
          recommended: formatGB(memory.recommended),
          total: formatGB(totalMemoryMB)
        })}
      >
        <div className="flex max-w-sm items-center gap-4">
          <Slider
            value={[values.memoryMB]}
            min={memory.min}
            max={memory.max}
            step={MEMORY_STEP_MB}
            aria-label={t('create.memoryLabel')}
            onValueChange={([mb]) => onChange({ memoryMB: mb })}
          />
          <span className="w-16 shrink-0 text-right text-sm font-medium tabular-nums">
            {formatGB(values.memoryMB)}
          </span>
        </div>
      </Field>
    </div>
  )
}

export function EulaStep({
  summary,
  accepted,
  error,
  onChange
}: {
  summary: { label: string; value: string }[]
  accepted: boolean
  error?: string
  onChange(accepted: boolean): void
}): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="space-y-5">
      <dl className="divide-y rounded-xl border bg-card">
        {summary.map((row) => (
          <div key={row.label} className="flex justify-between gap-4 px-4 py-3 text-sm">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="truncate font-medium">{row.value}</dd>
          </div>
        ))}
      </dl>

      <div className="rounded-xl bg-muted p-4">
        <p className="text-sm leading-relaxed">{t('create.eulaBody')}</p>
        <a
          href="https://aka.ms/MinecraftEULA"
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
        >
          {t('create.eulaLink')}
          <ExternalLink className="size-3.5" aria-hidden="true" />
        </a>
        <div className="mt-4 flex items-center gap-3">
          <Checkbox
            id="eula"
            checked={accepted}
            aria-invalid={Boolean(error)}
            onCheckedChange={(checked) => onChange(checked === true)}
          />
          <Label htmlFor="eula">{t('create.eulaAgree')}</Label>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}

export function CreatingView({
  type,
  progress,
  modpack
}: {
  type: ServerType
  progress: CreateProgress | null
  modpack: boolean
}): React.JSX.Element {
  const { t } = useTranslation()
  const steps: CreateStep[] = [
    'java',
    'server',
    ...(isLoaderType(type) ? (['loader'] as const) : []),
    ...(modpack ? (['modpack'] as const) : []),
    'configure'
  ]
  const currentIndex = progress ? steps.indexOf(progress.step) : 0
  return (
    <ol className="space-y-3" aria-live="polite">
      {steps.map((step, i) => {
        const done = i < currentIndex
        const active = i === currentIndex
        const showBar = active && progress?.total && progress.received !== undefined
        // インストーラーが動いている間は、どれだけ進んだかわからないので動く帯を出す
        const installing = active && step === 'loader' && !showBar
        return (
          <li
            key={step}
            className={cn('rounded-xl border bg-card px-4 py-3', !done && !active && 'opacity-60')}
          >
            <div className="flex items-center gap-3 text-sm">
              {done ? (
                <Check className="size-4 text-success" aria-hidden="true" />
              ) : active ? (
                <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden="true" />
              ) : (
                <span className="size-4 rounded-full border-[1.5px] border-muted-foreground" />
              )}
              <span className={cn(active && 'font-medium')}>
                {t(`create.progress.${step}`, { loader: t(`types.${type}`) })}
              </span>
              {showBar && (
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                  {step === 'modpack'
                    ? t('create.modpackFiles', {
                        done: progress.received!,
                        total: progress.total!
                      })
                    : `${formatMB(progress.received!)} / ${formatMB(progress.total!)}`}
                </span>
              )}
            </div>
            {showBar && (
              <Progress
                className="mt-3 h-1.5"
                value={Math.min(100, (progress.received! / progress.total!) * 100)}
              />
            )}
            {installing && (
              <>
                <div className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-primary/20">
                  <div className="absolute inset-y-0 w-1/3 animate-[indeterminate_1.4s_ease-in-out_infinite] rounded-full bg-primary" />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">{t('create.loaderWait')}</p>
              </>
            )}
          </li>
        )
      })}
    </ol>
  )
}

export function DoneView({
  name,
  onStart,
  onOpen
}: {
  name: string
  onStart(): void
  onOpen(): void
}): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center py-10 text-center">
      <CircleCheck className="size-12 text-success" aria-hidden="true" />
      <h2 className="mt-4 text-lg font-semibold">{t('create.doneTitle', { name })}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t('create.doneBody')}</p>
      <div className="mt-6 flex gap-2">
        <Button variant="ghost" onClick={onOpen}>
          {t('create.doneOpen')}
        </Button>
        <Button onClick={onStart}>{t('create.doneStart')}</Button>
      </div>
    </div>
  )
}

export function FailedView({
  message,
  onBack,
  onRetry
}: {
  message: string
  onBack(): void
  onRetry(): void
}): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center py-10 text-center">
      <TriangleAlert className="size-12 text-destructive" aria-hidden="true" />
      <h2 className="mt-4 text-lg font-semibold">{t('create.failedTitle')}</h2>
      <p className="mt-1 max-w-md text-sm leading-relaxed text-muted-foreground">{message}</p>
      <div className="mt-6 flex gap-2">
        <Button variant="ghost" onClick={onBack}>
          {t('common.back')}
        </Button>
        <Button onClick={onRetry}>
          <RotateCw aria-hidden="true" />
          {t('common.retry')}
        </Button>
      </div>
    </div>
  )
}

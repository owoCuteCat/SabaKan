import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import { errorMessage } from '@renderer/lib/errors'
import { formatGB } from '@renderer/lib/format'
import { cn } from '@renderer/lib/utils'
import { useNavigationStore } from '@renderer/stores/navigation'
import { useServersStore } from '@renderer/stores/servers'
import type { ModpackInfo } from '@shared/mods'
import {
  isLoaderType,
  isValidPlayerName,
  memoryLimits,
  type AppError,
  type CreateProgress,
  type GameVersion,
  type ServerType
} from '@shared/servers'
import {
  CreatingView,
  DetailsStep,
  DoneView,
  EulaStep,
  FailedView,
  TypeStep,
  VersionStep,
  type DetailsErrors,
  type DetailsValues
} from './steps'

const STEPS = ['type', 'version', 'details', 'eula'] as const
type Phase = (typeof STEPS)[number] | 'creating' | 'done' | 'failed'

/** サーバー作成ウィザード */
export function CreateServerPage(): React.JSX.Element {
  const { t } = useTranslation()
  const go = useNavigationStore((s) => s.go)
  const openServer = useNavigationStore((s) => s.openServer)
  const system = useServersStore((s) => s.system)
  const memory = useMemo(() => memoryLimits(system?.totalMemoryMB ?? 8192), [system])

  const [phase, setPhase] = useState<Phase>('type')
  const [type, setType] = useState<ServerType>('vanilla')
  // 種類ごとのバージョン一覧（種類を切り替えても、読み込み済みならすぐ出せるように）
  const [versionsByType, setVersionsByType] = useState<Partial<Record<ServerType, GameVersion[]>>>(
    {}
  )
  const [versionsError, setVersionsError] = useState<{ type: ServerType; message: string } | null>(
    null
  )
  const [selectedVersion, setSelectedVersion] = useState('')
  const [details, setDetails] = useState<DetailsValues>(() => ({
    name: t('create.defaultName'),
    ownerName: '',
    whitelist: true,
    memoryMB: memory.recommended
  }))
  const [detailErrors, setDetailErrors] = useState<DetailsErrors>({})
  const [eula, setEula] = useState(false)
  const [eulaError, setEulaError] = useState<string>()
  const [progress, setProgress] = useState<CreateProgress | null>(null)
  const [failure, setFailure] = useState<AppError | null>(null)
  const [createdId, setCreatedId] = useState<string | null>(null)

  const [versionsAttempt, setVersionsAttempt] = useState(0)
  /** Mod パックから作るとき */
  const [modpack, setModpack] = useState<ModpackInfo | null>(null)
  const [modpackLoading, setModpackLoading] = useState(false)
  const [modpackError, setModpackError] = useState<string | null>(null)

  const versions = versionsByType[type] ?? null
  // 選んだバージョンがこの種類にない（種類を変えた）ときは、一番新しいものにする
  const versionInfo = versions?.find((v) => v.id === selectedVersion) ?? versions?.[0]
  const version = modpack ? modpack.mcVersion : (versionInfo?.id ?? '')
  const loaded = versions !== null

  // 種類を選んだ時点で、バージョン一覧を先に読み込んでおく
  useEffect(() => {
    if (loaded) return
    let cancelled = false
    void window.sabakan.versions.list(type).then((result) => {
      if (cancelled) return
      if (result.ok) {
        setVersionsByType((current) => ({ ...current, [type]: result.value }))
        setVersionsError(null)
      } else {
        setVersionsError({ type, message: errorMessage(t, result.error) })
      }
    })
    return () => {
      cancelled = true
    }
  }, [type, t, versionsAttempt, loaded])

  const retryVersions = useCallback(() => {
    setVersionsError(null)
    setVersionsAttempt((n) => n + 1)
  }, [])

  useEffect(() => window.sabakan.events.onCreateProgress(setProgress), [])

  const stepIndex = STEPS.indexOf(phase as (typeof STEPS)[number])
  const inWizard = stepIndex !== -1

  function validateDetails(): boolean {
    const errors: DetailsErrors = {}
    const owner = details.ownerName.trim()
    if (!details.name.trim()) errors.name = t('create.errors.nameRequired')
    if (owner && !isValidPlayerName(owner)) errors.ownerName = t('create.errors.ownerInvalid')
    else if (details.whitelist && !owner) errors.ownerName = t('create.errors.ownerRequired')
    setDetailErrors(errors)
    return Object.keys(errors).length === 0
  }

  async function openModpack(): Promise<void> {
    setModpackLoading(true)
    setModpackError(null)
    const result = await window.sabakan.modpack.open()
    setModpackLoading(false)
    if (!result.ok) {
      setModpackError(errorMessage(t, result.error))
      return
    }
    const info = result.value
    if (!info) return
    setModpack(info)
    setType(info.type)
    setSelectedVersion(info.mcVersion)
    setDetails((d) => ({ ...d, name: info.name.trim().slice(0, 32) || d.name }))
    setPhase('details')
  }

  async function create(): Promise<void> {
    setPhase('creating')
    setProgress(null)
    setFailure(null)
    const result = await window.sabakan.servers.create({
      name: details.name.trim(),
      type,
      mcVersion: version,
      memoryMB: details.memoryMB,
      ownerName: details.ownerName.trim() || undefined,
      whitelist: details.whitelist,
      eulaAccepted: eula,
      modpackToken: modpack?.token
    })
    if (result.ok) {
      setCreatedId(result.value.meta.id)
      setPhase('done')
    } else {
      setFailure(result.error)
      setPhase('failed')
    }
  }

  function next(): void {
    if (phase === 'type') setPhase('version')
    else if (phase === 'version' && version) setPhase('details')
    else if (phase === 'details' && validateDetails()) setPhase('eula')
    else if (phase === 'eula') {
      if (!eula) setEulaError(t('create.errors.eulaRequired'))
      else void create()
    }
  }

  function back(): void {
    if (stepIndex <= 0) go('home')
    // Mod パックのときはバージョンを選ばないので、種類の画面に戻る
    else if (phase === 'details' && modpack) {
      setModpack(null)
      setPhase('type')
    } else setPhase(STEPS[stepIndex - 1])
  }

  async function startCreated(): Promise<void> {
    if (!createdId) return
    openServer(createdId)
    await window.sabakan.servers.start(createdId)
  }

  const titles: Record<Phase, string> = {
    type: t('create.typeTitle'),
    version: t('create.versionTitle'),
    details: t('create.detailsTitle'),
    eula: t('create.eulaTitle'),
    creating: t('create.creatingTitle'),
    done: '',
    failed: ''
  }

  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col px-10 pt-6 pb-8">
      <div className="flex gap-1.5" aria-hidden="true">
        {STEPS.map((step, i) => (
          <span
            key={step}
            className={cn(
              'h-1 flex-1 rounded-full',
              !inWizard || i <= stepIndex ? 'bg-primary' : 'bg-border'
            )}
          />
        ))}
      </div>
      {inWizard && (
        <p className="mt-3 text-xs text-muted-foreground">
          {t('create.step', { current: stepIndex + 1, total: STEPS.length })}
        </p>
      )}
      {titles[phase] && (
        <h1 className={cn('text-xl font-semibold tracking-tight', inWizard ? 'mt-1' : 'mt-4')}>
          {titles[phase]}
        </h1>
      )}

      <div className="mt-6">
        {phase === 'type' && (
          <TypeStep
            value={type}
            onChange={(next) => {
              setType(next)
              setModpack(null)
            }}
            onModpack={() => void openModpack()}
            modpackLoading={modpackLoading}
            modpackError={modpackError}
          />
        )}
        {phase === 'version' && (
          <VersionStep
            type={type}
            versions={versions}
            loadError={versionsError?.type === type ? versionsError.message : null}
            value={version}
            onChange={setSelectedVersion}
            onRetry={retryVersions}
          />
        )}
        {phase === 'details' && (
          <DetailsStep
            values={details}
            errors={detailErrors}
            memory={memory}
            totalMemoryMB={system?.totalMemoryMB ?? 8192}
            onChange={(patch) => {
              setDetails((d) => ({ ...d, ...patch }))
              setDetailErrors({})
            }}
          />
        )}
        {phase === 'eula' && (
          <EulaStep
            summary={[
              ...(modpack
                ? [
                    {
                      label: t('create.summaryModpack'),
                      value: t('create.modpackSummary', {
                        name: modpack.name,
                        count: modpack.fileCount
                      })
                    }
                  ]
                : []),
              { label: t('create.summaryType'), value: t(`types.${type}`) },
              { label: t('create.summaryVersion'), value: version },
              ...(isLoaderType(type) && (modpack?.loaderVersion ?? versionInfo?.loaderVersion)
                ? [
                    {
                      label: t('create.summaryLoader'),
                      value: `${t(`types.${type}`)} ${modpack?.loaderVersion ?? versionInfo?.loaderVersion}`
                    }
                  ]
                : []),
              { label: t('create.summaryName'), value: details.name.trim() },
              { label: t('create.summaryMemory'), value: formatGB(details.memoryMB) }
            ]}
            accepted={eula}
            error={eulaError}
            onChange={(accepted) => {
              setEula(accepted)
              setEulaError(undefined)
            }}
          />
        )}
        {phase === 'creating' && (
          <CreatingView type={type} progress={progress} modpack={modpack !== null} />
        )}
        {phase === 'done' && (
          <DoneView
            name={details.name.trim()}
            onStart={() => void startCreated()}
            onOpen={() => createdId && openServer(createdId)}
          />
        )}
        {phase === 'failed' && failure && (
          <FailedView
            message={errorMessage(t, failure)}
            onBack={() => setPhase(failure.code === 'playerNotFound' ? 'details' : 'eula')}
            onRetry={() => void create()}
          />
        )}
      </div>

      {inWizard && (
        <div className="mt-auto flex items-center justify-between gap-2 pt-8">
          <Button variant="ghost" onClick={back}>
            {stepIndex === 0 ? (
              t('common.cancel')
            ) : (
              <>
                <ArrowLeft aria-hidden="true" />
                {t('common.back')}
              </>
            )}
          </Button>
          <Button onClick={next}>
            {phase === 'eula' ? t('create.createButton') : t('common.next')}
            {phase !== 'eula' && <ArrowRight aria-hidden="true" />}
          </Button>
        </div>
      )}
    </div>
  )
}

import { useState } from 'react'
import {
  CircleCheck,
  Coffee,
  FileText,
  FolderOpen,
  LoaderCircle,
  MemoryStick,
  Network,
  Package,
  Play,
  Plus,
  Settings2,
  SquareTerminal,
  TriangleAlert,
  Unplug
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import { errorMessage } from '@renderer/lib/errors'
import { formatGB } from '@renderer/lib/format'
import { useServersStore } from '@renderer/stores/servers'
import type { OpenTarget } from '@shared/ipc'
import {
  isLoaderType,
  memoryLimits,
  type AppError,
  type Diagnosis,
  type DiagnosisCode,
  type Result,
  type ServerSummary
} from '@shared/servers'

/** 埋め込む値の説明文がある原因 */
const WITH_DETAIL = ['javaVersion', 'modMissingDependency', 'modConflict'] as const
type DetailCode = (typeof WITH_DETAIL)[number]
const hasDetailText = (code: DiagnosisCode): code is DetailCode =>
  (WITH_DETAIL as readonly DiagnosisCode[]).includes(code)

/** 異常終了したときに、考えられる原因と直し方を出す */
export function CrashPanel({
  server,
  onShowConsole,
  onShowSettings,
  onShowMods,
  onStart
}: {
  server: ServerSummary
  onShowConsole(): void
  onShowSettings(): void
  onShowMods(): void
  /** 起動する（Mod サーバーは前提 Mod のチェックをしてから） */
  onStart(): void
}): React.JSX.Element {
  const { t } = useTranslation()
  const system = useServersStore((s) => s.system)
  const id = server.meta.id
  const exit = server.lastExit!
  const causes = exit.diagnosis?.length ? exit.diagnosis : [{ code: 'unknown' as const }]
  const loader = isLoaderType(server.meta.type)
  const [working, setWorking] = useState<string | null>(null)
  const [fixed, setFixed] = useState<string | null>(null)
  const [error, setError] = useState<AppError | null>(null)
  const open = (target: OpenTarget): void => void window.sabakan.servers.openPath(id, target)
  const recommended = memoryLimits(system?.totalMemoryMB ?? 8192).recommended

  /** 直す操作を実行し、うまくいったら「もう一度起動」を出す */
  async function fix<T>(
    key: string,
    action: () => Promise<Result<T>>,
    message: (value: T) => string
  ): Promise<void> {
    setWorking(key)
    setError(null)
    const res = await action()
    setWorking(null)
    if (res.ok) setFixed(message(res.value))
    else setError(res.error)
  }

  function FixButton({
    id: key,
    icon: Icon,
    label,
    onClick
  }: {
    id: string
    icon: typeof Package
    label: string
    onClick(): void
  }): React.JSX.Element {
    return (
      <Button size="sm" disabled={working !== null || fixed !== null} onClick={onClick}>
        {working === key ? (
          <LoaderCircle className="animate-spin" aria-hidden="true" />
        ) : (
          <Icon aria-hidden="true" />
        )}
        {label}
      </Button>
    )
  }

  const settingsButton = (
    <Button variant="outline" size="sm" onClick={onShowSettings}>
      <Settings2 aria-hidden="true" />
      {t('diagnosis.toSettings')}
    </Button>
  )
  const modsButton = loader ? (
    <Button variant="outline" size="sm" onClick={onShowMods}>
      <Package aria-hidden="true" />
      {t('diagnosis.openMods')}
    </Button>
  ) : null
  const folderButton = (
    <Button variant="outline" size="sm" onClick={() => open('server')}>
      <FolderOpen aria-hidden="true" />
      {t('diagnosis.openFolder')}
    </Button>
  )

  function actions(cause: Diagnosis): React.ReactNode {
    switch (cause.code) {
      case 'portInUse':
        return (
          <>
            <FixButton
              id="port"
              icon={Network}
              label={t('diagnosis.fix.port')}
              onClick={() =>
                void fix(
                  'port',
                  () => window.sabakan.servers.useFreePort(id),
                  (port) => t('diagnosis.fixed.port', { port })
                )
              }
            />
            {settingsButton}
          </>
        )
      case 'memoryTooLarge':
        return (
          <>
            {server.meta.memoryMB.max > recommended && (
              <FixButton
                id="memory"
                icon={MemoryStick}
                label={t('diagnosis.fix.memory', { size: formatGB(recommended) })}
                onClick={() =>
                  void fix(
                    'memory',
                    () => window.sabakan.servers.updateSettings(id, { memoryMB: recommended }),
                    () => t('diagnosis.fixed.memory', { size: formatGB(recommended) })
                  )
                }
              />
            )}
            {settingsButton}
          </>
        )
      case 'outOfMemory':
        return settingsButton
      case 'javaVersion': {
        const major = Number(cause.detail)
        return Number.isInteger(major) && major !== server.meta.javaMajor ? (
          <FixButton
            id="java"
            icon={Coffee}
            label={t('diagnosis.fix.java', { version: major })}
            onClick={() =>
              void fix(
                'java',
                () => window.sabakan.servers.setJava(id, major),
                () => t('diagnosis.fixed.java', { version: major })
              )
            }
          />
        ) : (
          modsButton
        )
      }
      case 'modMissingDependency':
        return (
          <>
            {cause.detail && loader && (
              <FixButton
                id="dependency"
                icon={Plus}
                label={t('diagnosis.fix.dependency', { mod: cause.detail })}
                onClick={() =>
                  void fix(
                    'dependency',
                    () => window.sabakan.mods.installById(id, cause.detail!),
                    (r) =>
                      t('diagnosis.fixed.dependency', {
                        names: r.installed.join(', ') || cause.detail
                      })
                  )
                }
              />
            )}
            {modsButton}
          </>
        )
      case 'modClientOnly':
        return (
          <>
            {loader && (
              <FixButton
                id="client"
                icon={Unplug}
                label={t('diagnosis.fix.clientOnly')}
                onClick={() =>
                  void fix(
                    'client',
                    () => window.sabakan.mods.disableClientOnly(id),
                    (names) =>
                      names.length > 0
                        ? t('diagnosis.fixed.clientOnly', { names: names.join(', ') })
                        : t('diagnosis.fixed.noClientOnly')
                  )
                }
              />
            )}
            {modsButton}
          </>
        )
      case 'modDuplicate':
      case 'modConflict':
        return modsButton
      case 'eula':
      case 'worldLoad':
        return folderButton
      default:
        return null
    }
  }

  return (
    <section
      role="alert"
      aria-labelledby="crash-title"
      className="mt-4 rounded-xl border border-destructive/40 bg-card p-5"
    >
      <div className="flex items-center gap-2">
        <TriangleAlert className="size-4 shrink-0 text-destructive" aria-hidden="true" />
        <h2 id="crash-title" className="text-sm font-semibold">
          {t('diagnosis.title')}
        </h2>
        <span className="text-xs text-muted-foreground">
          {t('diagnosis.exitCode', { code: exit.code ?? '-' })}
        </span>
      </div>

      <p className="mt-3 text-xs font-medium text-muted-foreground">{t('diagnosis.causeLabel')}</p>
      <ul className="mt-2 space-y-3">
        {causes.map((cause) => {
          const buttons = actions(cause)
          return (
            <li key={cause.code} className="rounded-lg bg-muted p-3.5">
              <p className="text-sm font-medium">{t(`diagnosis.${cause.code}.title`)}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t(`diagnosis.${cause.code}.fix`)}
              </p>
              {cause.detail && hasDetailText(cause.code) && (
                <p className="mt-1.5 text-xs font-medium">
                  {t(`diagnosis.${cause.code}.detail`, { detail: cause.detail })}
                </p>
              )}
              {cause.line && (
                <code className="selectable mt-2 block rounded-md border bg-console px-2.5 py-1.5 font-mono text-[11px] leading-relaxed break-all">
                  {cause.line}
                </code>
              )}
              {buttons && <div className="mt-2.5 flex flex-wrap gap-2">{buttons}</div>}
            </li>
          )
        })}
      </ul>

      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {errorMessage(t, error)}
        </p>
      )}
      {fixed && (
        <div className="mt-3 flex items-center gap-3 rounded-lg border border-success/40 p-3">
          <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm">{fixed}</p>
          <Button size="sm" onClick={onStart}>
            <Play aria-hidden="true" />
            {t('diagnosis.startAgain')}
          </Button>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={onShowConsole}>
          <SquareTerminal aria-hidden="true" />
          {t('diagnosis.showConsole')}
        </Button>
        {exit.crashReport && (
          <Button variant="outline" size="sm" onClick={() => open('crashReport')}>
            <FileText aria-hidden="true" />
            {t('diagnosis.openCrashReport')}
          </Button>
        )}
      </div>
    </section>
  )
}

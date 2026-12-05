import { useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Download, LoaderCircle, Monitor, Moon, RefreshCw, RotateCw, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import { Progress } from '@renderer/components/ui/progress'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { errorMessage } from '@renderer/lib/errors'
import { useServersStore } from '@renderer/stores/servers'
import { useSettingsStore } from '@renderer/stores/settings'
import { useUpdateStore } from '@renderer/stores/update'
import type { AppError } from '@shared/servers'
import type { LanguagePreference, ThemePreference } from '@shared/settings'

const selectedItem =
  'data-[state=on]:bg-primary-soft data-[state=on]:text-primary data-[state=on]:font-medium'

function Section({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="mt-8">
      <h2 className="mb-2 text-xs font-medium text-muted-foreground">{title}</h2>
      <div className="divide-y rounded-xl border bg-card">{children}</div>
    </section>
  )
}

function Row({
  label,
  hint,
  children
}: {
  label: string
  hint?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-6 px-5 py-4">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

/** アプリのアップデート（GitHub Releases） */
function UpdateRow(): React.JSX.Element {
  const { t } = useTranslation()
  const status = useUpdateStore((s) => s.status)
  const running = useServersStore((s) => s.servers.some((x) => x.state !== 'stopped'))
  const [error, setError] = useState<AppError | null>(null)

  let hint: string
  let action: React.ReactNode = null
  switch (status.phase) {
    case 'unsupported':
      hint = t('update.unsupported')
      break
    case 'checking':
      hint = t('update.checking')
      action = <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden="true" />
      break
    case 'available':
      hint = t('update.available', { version: status.version })
      action = (
        <Button size="sm" onClick={() => void window.sabakan.update.download()}>
          <Download aria-hidden="true" />
          {t('update.download')}
        </Button>
      )
      break
    case 'downloading':
      hint = t('update.downloading', { percent: status.percent ?? 0 })
      action = <Progress className="h-1.5 w-32" value={status.percent ?? 0} />
      break
    case 'ready':
      hint = running ? t('update.stopServers') : t('update.ready', { version: status.version })
      action = (
        <Button
          size="sm"
          disabled={running}
          onClick={async () => {
            const result = await window.sabakan.update.install()
            if (!result.ok) setError(result.error)
          }}
        >
          <RotateCw aria-hidden="true" />
          {t('update.install')}
        </Button>
      )
      break
    default:
      hint =
        status.phase === 'none'
          ? t('update.none')
          : status.phase === 'error'
            ? t('update.error')
            : t('update.idle')
      action = (
        <Button variant="outline" size="sm" onClick={() => void window.sabakan.update.check()}>
          <RefreshCw aria-hidden="true" />
          {t('update.check')}
        </Button>
      )
  }

  return (
    <Row label={t('update.title')} hint={error ? errorMessage(t, error) : hint}>
      {action}
    </Row>
  )
}

export function SettingsPage(): React.JSX.Element {
  const { t } = useTranslation()
  const settings = useSettingsStore((s) => s.settings)
  const appInfo = useSettingsStore((s) => s.appInfo)
  const update = useSettingsStore((s) => s.update)

  if (!settings) return <></>

  const themes: { value: ThemePreference; label: string; icon: LucideIcon }[] = [
    { value: 'system', label: t('settings.themeSystem'), icon: Monitor },
    { value: 'light', label: t('settings.themeLight'), icon: Sun },
    { value: 'dark', label: t('settings.themeDark'), icon: Moon }
  ]

  // 言語名は、その言語自身の書き方で出す（読めない言語に切り替えてしまっても戻せるように）
  const languages: { value: LanguagePreference; label: string }[] = [
    { value: 'system', label: t('settings.languageSystem') },
    { value: 'ja', label: '日本語' },
    { value: 'en', label: 'English' }
  ]

  return (
    <div className="mx-auto max-w-3xl px-10 pt-6 pb-10">
      <h1 className="text-xl font-semibold tracking-tight">{t('settings.title')}</h1>

      <Section title={t('settings.appearance')}>
        <Row label={t('settings.theme')}>
          <ToggleGroup
            type="single"
            variant="outline"
            value={settings.theme}
            aria-label={t('settings.theme')}
            // 選択中のものをもう一度押すと空になるので、そのときは何もしない
            onValueChange={(value) => value && void update({ theme: value as ThemePreference })}
          >
            {themes.map(({ value, label, icon: Icon }) => (
              <ToggleGroupItem key={value} value={value} className={selectedItem}>
                <Icon aria-hidden="true" />
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Row>
        <Row label={t('settings.language')} hint={t('settings.languageHint')}>
          <ToggleGroup
            type="single"
            variant="outline"
            value={settings.language}
            aria-label={t('settings.language')}
            onValueChange={(value) =>
              value && void update({ language: value as LanguagePreference })
            }
          >
            {languages.map(({ value, label }) => (
              <ToggleGroupItem key={value} value={value} className={selectedItem}>
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Row>
      </Section>

      <Section title={t('settings.about')}>
        <Row label={t('settings.version')}>
          <span className="text-sm text-muted-foreground tabular-nums">{appInfo?.version}</span>
        </Row>
        <UpdateRow />
        <Row label={t('settings.license')}>
          <span className="text-sm text-muted-foreground">MIT</span>
        </Row>
        <p className="px-5 py-4 text-xs leading-relaxed text-muted-foreground">
          {t('settings.disclaimer')}
        </p>
      </Section>
    </div>
  )
}

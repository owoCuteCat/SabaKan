import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AppLogo } from '@renderer/components/AppLogo'
import { Button } from '@renderer/components/ui/button'
import { useNavigationStore } from '@renderer/stores/navigation'

/** サーバーがまだ1つもないときの画面 */
export function HomePage(): React.JSX.Element {
  const { t } = useTranslation()
  const go = useNavigationStore((s) => s.go)

  const steps = [
    { title: t('home.step1Title'), body: t('home.step1Body') },
    { title: t('home.step2Title'), body: t('home.step2Body') },
    { title: t('home.step3Title'), body: t('home.step3Body') }
  ]

  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center px-8 pb-16 text-center">
      <AppLogo className="size-16" />
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">{t('home.title')}</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
        {t('home.body')}
      </p>
      <Button size="lg" className="mt-6" onClick={() => go('create')}>
        <Plus aria-hidden="true" />
        {t('home.cta')}
      </Button>

      <ol className="mt-12 grid w-full grid-cols-3 gap-3">
        {steps.map((step, i) => (
          <li key={step.title} className="rounded-xl border bg-card p-4 text-left">
            <span className="flex size-6 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
              {i + 1}
            </span>
            <p className="mt-3 text-sm font-medium">{step.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{step.body}</p>
          </li>
        ))}
      </ol>
    </div>
  )
}

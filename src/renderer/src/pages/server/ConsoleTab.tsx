import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CloudSun, Save, SendHorizontal, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { errorMessage } from '@renderer/lib/errors'
import { cn } from '@renderer/lib/utils'
import { useServersStore } from '@renderer/stores/servers'
import type { LogLevel, ServerSummary } from '@shared/servers'

const LEVEL_CLASS: Record<LogLevel, string> = {
  info: 'text-foreground/90',
  warn: 'text-warning',
  error: 'text-destructive',
  other: 'text-muted-foreground'
}

const QUICK_COMMANDS = [
  { command: 'time set day', icon: Sun, label: 'quickDay' },
  { command: 'weather clear', icon: CloudSun, label: 'quickClear' },
  { command: 'save-all', icon: Save, label: 'quickSave' }
] as const

export function ConsoleTab({ server }: { server: ServerSummary }): React.JSX.Element {
  const { t } = useTranslation()
  const id = server.meta.id
  const logs = useServersStore((s) => s.logs[id])
  const loadLogs = useServersStore((s) => s.loadLogs)
  const [command, setCommand] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)

  useEffect(() => {
    void loadLogs(id)
  }, [id, loadLogs])

  // 一番下を見ているときだけ、新しいログに合わせて自動でスクロールする
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  }, [logs])

  async function send(text: string): Promise<void> {
    const trimmed = text.trim()
    if (!trimmed) return
    const result = await window.sabakan.servers.sendCommand(id, trimmed)
    if (!result.ok) {
      setError(errorMessage(t, result.error))
      return
    }
    setError(null)
    setHistory((h) => [trimmed, ...h.filter((x) => x !== trimmed)].slice(0, 50))
    setHistoryIndex(-1)
    stickToBottom.current = true
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'ArrowUp' && history.length > 0) {
      e.preventDefault()
      const next = Math.min(historyIndex + 1, history.length - 1)
      setHistoryIndex(next)
      setCommand(history[next])
    } else if (e.key === 'ArrowDown' && historyIndex >= 0) {
      e.preventDefault()
      const next = historyIndex - 1
      setHistoryIndex(next)
      setCommand(next >= 0 ? history[next] : '')
    }
  }

  return (
    <div className="flex h-full min-h-[360px] flex-col gap-3">
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
        className="selectable min-h-0 flex-1 overflow-y-auto rounded-xl border bg-console p-4 font-mono text-xs leading-relaxed"
        role="log"
        aria-label={t('server.tabConsole')}
      >
        {!logs || logs.length === 0 ? (
          <p className="text-muted-foreground">{t('console.empty')}</p>
        ) : (
          logs.map((line, i) => (
            <div key={i} className={cn('break-all whitespace-pre-wrap', LEVEL_CLASS[line.level])}>
              {line.text}
            </div>
          ))
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {QUICK_COMMANDS.map(({ command: cmd, icon: Icon, label }) => (
          <Button key={cmd} variant="outline" size="sm" onClick={() => void send(cmd)}>
            <Icon aria-hidden="true" />
            {t(`console.${label}`)}
          </Button>
        ))}
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void send(command).then(() => setCommand(''))
        }}
      >
        <Input
          value={command}
          onChange={(e) => {
            setCommand(e.target.value)
            setError(null)
          }}
          onKeyDown={onKeyDown}
          placeholder={t('console.placeholder')}
          aria-label={t('console.placeholder')}
          aria-invalid={Boolean(error)}
          spellCheck={false}
          autoComplete="off"
          className="font-mono"
        />
        <Button type="submit" aria-label={t('console.send')}>
          <SendHorizontal aria-hidden="true" />
          {t('console.send')}
        </Button>
      </form>
      {error && (
        <p role="alert" className="-mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

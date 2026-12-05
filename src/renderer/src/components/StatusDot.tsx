import type { ServerSummary } from '@shared/servers'
import { cn } from '@renderer/lib/utils'

/** サーバーの状態を表す丸印（色だけに頼らず、横に文字も出すこと） */
export function StatusDot({
  server,
  className
}: {
  server: Pick<ServerSummary, 'state' | 'lastExit'>
  className?: string
}): React.JSX.Element {
  const crashed = server.state === 'stopped' && server.lastExit?.crashed
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block size-2 shrink-0 rounded-full',
        server.state === 'running' && 'bg-success',
        (server.state === 'starting' || server.state === 'stopping') && 'animate-pulse bg-warning',
        server.state === 'stopped' &&
          (crashed ? 'bg-destructive' : 'border-[1.5px] border-muted-foreground'),
        className
      )}
    />
  )
}

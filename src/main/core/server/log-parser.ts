import type { LogLevel } from '../../../shared/servers'

/**
 * サーバーのログ1行から、状態の変化を読み取る。
 * 例: "[12:00:00] [Server thread/INFO]: Steve joined the game"
 */

export type LogEvent =
  { type: 'done' } | { type: 'join'; name: string } | { type: 'leave'; name: string }

const DONE = /Done \([^)]*\)! For help, type/
// "]: " の直後に ID がある行だけを見る（チャットの "<Steve> Bob joined the game" には反応しない）
// 26.x からは "System chat: Steve joined the game" のように前に付くことがある
const JOIN = [
  /\]: (?:System chat: )?([A-Za-z0-9_]{1,16}) joined the game\s*$/,
  // "Steve[/127.0.0.1:50000] logged in with entity id 21 at (...)"（どのバージョンでも同じ形）
  /\]: ([A-Za-z0-9_]{1,16})\[[^\]]*\] logged in with entity id \d+/
]
const LEAVE = [
  /\]: (?:System chat: )?([A-Za-z0-9_]{1,16}) left the game\s*$/,
  // "Steve lost connection: Disconnected"
  /\]: ([A-Za-z0-9_]{1,16}) lost connection: /
]

function matchName(patterns: RegExp[], line: string): string | undefined {
  for (const pattern of patterns) {
    const m = pattern.exec(line)
    if (m) return m[1]
  }
  return undefined
}

export function parseLogEvent(line: string): LogEvent | null {
  if (DONE.test(line)) return { type: 'done' }
  const join = matchName(JOIN, line)
  if (join) return { type: 'join', name: join }
  const leave = matchName(LEAVE, line)
  if (leave) return { type: 'leave', name: leave }
  return null
}

export function levelOf(line: string): LogLevel {
  const m = /[/ ](INFO|WARN|ERROR|FATAL)\]/.exec(line)
  if (!m) return 'other'
  if (m[1] === 'INFO') return 'info'
  if (m[1] === 'WARN') return 'warn'
  return 'error'
}

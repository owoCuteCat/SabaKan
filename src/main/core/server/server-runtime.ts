import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { EventEmitter } from 'events'
import type { Readable } from 'stream'
import { StringDecoder } from 'string_decoder'
import {
  LOG_LIMIT,
  type ExitInfo,
  type LogLevel,
  type LogLine,
  type ServerState
} from '../../../shared/servers'
import { killProcessTree } from '../process'
import { diagnose } from './diagnose'
import { levelOf, parseLogEvent } from './log-parser'

/** 停止コマンドを送ってから、強制終了するまでの時間 */
const STOP_TIMEOUT_MS = 60_000
/** ログを画面に送る間隔（1行ずつ送ると重くなるため、まとめて送る） */
const LOG_FLUSH_MS = 100

/** 1台のサーバー（java.exe）の起動・停止・ログ */
export class ServerRuntime extends EventEmitter<{
  changed: []
  log: [LogLine[]]
  /** 終わったとき。wasRunning は「起動完了まで行っていたか」 */
  exit: [ExitInfo, { wasRunning: boolean }]
}> {
  state: ServerState = 'stopped'
  startedAt?: number
  readonly players = new Set<string>()
  logs: LogLine[] = []
  lastExit?: ExitInfo

  private child?: ChildProcessWithoutNullStreams
  private pending: LogLine[] = []
  private flushTimer?: NodeJS.Timeout
  private killTimer?: NodeJS.Timeout
  private exitWaiters: (() => void)[] = []
  private lineWaiters: { pattern: RegExp; resolve: (found: boolean) => void }[] = []

  private setState(state: ServerState): void {
    this.state = state
    this.emit('changed')
  }

  /** 起動の準備を始める（Java の確認などの前に「起動中」にする） */
  beginStarting(): void {
    this.players.clear()
    this.logs = []
    this.lastExit = undefined
    this.setState('starting')
  }

  /** 準備の途中で失敗したとき */
  abortStarting(): void {
    if (this.state === 'starting' && !this.child) this.setState('stopped')
  }

  spawn(javaExe: string, args: string[], cwd: string): void {
    const child = spawn(javaExe, args, { cwd, windowsHide: true, stdio: 'pipe' })
    this.child = child
    this.startedAt = Date.now()
    this.attach(child.stdout)
    this.attach(child.stderr)
    child.stdin.on('error', () => undefined)
    child.on('error', (error) => {
      this.pushLine(`[SabaKan] ${error.message}`, 'error')
      // 起動そのものに失敗したときは exit が来ない
      if (child.pid === undefined) this.finish(null)
    })
    child.on('exit', (code) => this.finish(code))
    this.emit('changed')
  }

  /** コマンドを送る。"stop" は停止の処理として扱う */
  send(command: string): boolean {
    if (!this.child || (this.state !== 'starting' && this.state !== 'running')) return false
    if (command.trim().toLowerCase() === 'stop') {
      this.stop()
      return true
    }
    this.pushLine(`> ${command}`, 'other')
    this.child.stdin.write(`${command}\n`)
    return true
  }

  stop(): void {
    if (!this.child || this.state === 'stopping' || this.state === 'stopped') return
    this.setState('stopping')
    this.pushLine('> stop', 'other')
    this.child.stdin.write('stop\n')
    this.killTimer = setTimeout(() => this.kill(), STOP_TIMEOUT_MS)
  }

  /** 止まらないときの最終手段（子プロセスごと終了する） */
  kill(): void {
    killProcessTree(this.child?.pid)
  }

  /** pattern に合う行が出るまで待つ（時間切れ・終了したら false） */
  waitForLine(pattern: RegExp, timeoutMs: number): Promise<boolean> {
    if (!this.child) return Promise.resolve(false)
    return new Promise((resolve) => {
      const waiter = {
        pattern,
        resolve: (found: boolean): void => {
          clearTimeout(timer)
          this.lineWaiters = this.lineWaiters.filter((w) => w !== waiter)
          resolve(found)
        }
      }
      const timer = setTimeout(() => waiter.resolve(false), timeoutMs)
      this.lineWaiters.push(waiter)
    })
  }

  /** SabaKan からのお知らせをコンソールに出す */
  note(text: string): void {
    this.pushLine(`[SabaKan] ${text}`, 'other')
  }

  waitForExit(): Promise<void> {
    if (this.state === 'stopped') return Promise.resolve()
    return new Promise((resolve) => this.exitWaiters.push(resolve))
  }

  private attach(stream: Readable): void {
    const decoder = new StringDecoder('utf8')
    let buffer = ''
    stream.on('data', (chunk: Buffer) => {
      buffer += decoder.write(chunk)
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) this.onLine(line)
    })
    stream.on('end', () => {
      buffer += decoder.end()
      if (buffer) this.onLine(buffer)
      buffer = ''
    })
  }

  private onLine(text: string): void {
    this.pushLine(text, levelOf(text))
    for (const waiter of [...this.lineWaiters]) {
      if (waiter.pattern.test(text)) waiter.resolve(true)
    }
    const event = parseLogEvent(text)
    if (!event) return
    if (event.type === 'done') {
      if (this.state === 'starting') this.setState('running')
    } else if (event.type === 'join') {
      this.players.add(event.name)
      this.emit('changed')
    } else if (this.players.delete(event.name)) {
      this.emit('changed')
    }
  }

  private pushLine(text: string, level: LogLevel): void {
    const line = { text, level }
    this.logs.push(line)
    if (this.logs.length > LOG_LIMIT) this.logs.splice(0, this.logs.length - LOG_LIMIT)
    this.pending.push(line)
    this.flushTimer ??= setTimeout(() => this.flush(), LOG_FLUSH_MS)
  }

  private flush(): void {
    clearTimeout(this.flushTimer)
    this.flushTimer = undefined
    const lines = this.pending
    this.pending = []
    if (lines.length > 0) this.emit('log', lines)
  }

  private finish(code: number | null): void {
    if (!this.child) return
    clearTimeout(this.killTimer)
    // 起動中に終わった、または停止の操作をしていないのにエラーで終わった → 異常終了
    const wasRunning = this.state === 'running' || this.state === 'stopping'
    const crashed = this.state === 'starting' || (this.state === 'running' && code !== 0)
    this.lastExit = { code, crashed }
    if (crashed) {
      const { causes, crashReport } = diagnose(this.logs.map((l) => l.text))
      this.lastExit.diagnosis = causes
      this.lastExit.crashReport = crashReport
    }
    this.child = undefined
    this.startedAt = undefined
    this.players.clear()
    this.pushLine(`[SabaKan] exit code ${code ?? '-'}`, crashed ? 'error' : 'other')
    this.flush()
    for (const waiter of [...this.lineWaiters]) waiter.resolve(false)
    this.setState('stopped')
    this.emit('exit', this.lastExit, { wasRunning })
    for (const resolve of this.exitWaiters.splice(0)) resolve()
  }
}

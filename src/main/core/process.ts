import { execFile } from 'child_process'

/** プロセスを子プロセスごと強制終了する（Windows の taskkill） */
export function killProcessTree(pid: number | undefined): void {
  if (pid === undefined) return
  execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => undefined)
}

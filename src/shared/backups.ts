/**
 * バックアップの型
 */

/**
 * - manual: 手動
 * - auto: 一定時間ごと
 * - stop: サーバーを止めたとき
 * - restore: 復元する直前の状態
 */
export type BackupKind = 'manual' | 'auto' | 'stop' | 'restore'

export interface BackupInfo {
  file: string
  kind: BackupKind
  /** ISO 形式の日時 */
  createdAt: string
  size: number
}

export interface BackupSettings {
  /** 動いている間、何時間ごとに取るか（0 は取らない） */
  intervalHours: number
  /** サーバーを止めたときに取る */
  onStop: boolean
  /** 自動で取ったものを、いくつまで残すか（手動のものは消さない） */
  keep: number
}

export const DEFAULT_BACKUP: BackupSettings = { intervalHours: 0, onStop: true, keep: 5 }
export const BACKUP_INTERVALS = [0, 1, 3, 6, 12, 24] as const
export const BACKUP_KEEP_MIN = 1
export const BACKUP_KEEP_MAX = 50

export function isBackupSettings(value: unknown): value is BackupSettings {
  const v = value as Partial<BackupSettings> | null
  return (
    typeof v === 'object' &&
    v !== null &&
    (BACKUP_INTERVALS as readonly number[]).includes(v.intervalHours as number) &&
    typeof v.onStop === 'boolean' &&
    Number.isInteger(v.keep) &&
    (v.keep as number) >= BACKUP_KEEP_MIN &&
    (v.keep as number) <= BACKUP_KEEP_MAX
  )
}

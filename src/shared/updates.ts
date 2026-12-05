/**
 * アプリの自動アップデートの状態
 * - unsupported: 開発中やポータブル版など、自動アップデートできない
 */
export type UpdatePhase =
  'unsupported' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error'

export interface UpdateStatus {
  phase: UpdatePhase
  /** 新しいバージョン */
  version?: string
  /** ダウンロードの進み具合（0〜100） */
  percent?: number
  error?: string
}

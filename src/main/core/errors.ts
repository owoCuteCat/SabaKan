import type { AppError, ErrorCode, Result } from '../../shared/servers'

/** 画面に種類を伝えたいエラー */
export class SabakanError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly detail?: string
  ) {
    super(detail ? `${code}: ${detail}` : code)
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof SabakanError) return { code: error.code, detail: error.detail }
  return { code: 'unknown', detail: error instanceof Error ? error.message : String(error) }
}

/** 例外を Result に変える（IPC で画面にエラーの種類を渡すため） */
export async function toResult<T>(fn: () => Promise<T> | T): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (error) {
    console.error('[SabaKan]', error)
    return { ok: false, error: toAppError(error) }
  }
}

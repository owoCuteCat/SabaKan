import type { TFunction } from 'i18next'
import type { AppError } from '@shared/servers'

/** エラーを「何が起きて、どうすればいいか」の文に変える */
export function errorMessage(t: TFunction, error: AppError): string {
  return t(`errors.${error.code}`, { detail: error.detail ?? '' })
}

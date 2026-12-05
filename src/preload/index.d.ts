import type { SabakanApi } from '../shared/ipc'

declare global {
  interface Window {
    sabakan: SabakanApi
  }
}

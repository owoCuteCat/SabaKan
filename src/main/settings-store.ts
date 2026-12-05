import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { app } from 'electron'
import {
  applySettingsPatch,
  DEFAULT_SETTINGS,
  normalizeSettings,
  type AppSettings
} from '../shared/settings'

/** settings.json の読み書き */
export class SettingsStore {
  private readonly filePath: string
  private current: AppSettings

  constructor(filePath = join(app.getPath('userData'), 'settings.json')) {
    this.filePath = filePath
    this.current = this.load()
  }

  get(): AppSettings {
    return this.current
  }

  update(patch: unknown): AppSettings {
    this.current = applySettingsPatch(this.current, patch)
    this.save()
    return this.current
  }

  private load(): AppSettings {
    try {
      return normalizeSettings(JSON.parse(readFileSync(this.filePath, 'utf8')))
    } catch {
      // 初回起動、またはファイルが壊れているときは初期設定で始める
      return { ...DEFAULT_SETTINGS }
    }
  }

  /** 書き込み中に落ちてもファイルが壊れないよう、一時ファイルに書いてから置き換える */
  private save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true })
    const tmp = `${this.filePath}.tmp`
    writeFileSync(tmp, JSON.stringify(this.current, null, 2), 'utf8')
    renameSync(tmp, this.filePath)
  }
}

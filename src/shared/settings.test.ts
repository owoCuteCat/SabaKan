import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  applySettingsPatch,
  normalizeSettings,
  resolveLanguage,
  toSupportedLanguage
} from './settings'

describe('normalizeSettings', () => {
  it('壊れた中身なら初期設定に戻す', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings('hello')).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings([1, 2])).toEqual(DEFAULT_SETTINGS)
  })

  it('正しい値はそのまま使う', () => {
    expect(normalizeSettings({ theme: 'dark', language: 'en' })).toEqual({
      schemaVersion: 1,
      theme: 'dark',
      language: 'en'
    })
  })

  it('正しくない値だけ初期値にする', () => {
    expect(normalizeSettings({ theme: 'purple', language: 'ja' })).toEqual({
      schemaVersion: 1,
      theme: 'system',
      language: 'ja'
    })
  })
})

describe('applySettingsPatch', () => {
  const current = { schemaVersion: 1, theme: 'dark', language: 'en' } as const

  it('指定した項目だけ変える', () => {
    expect(applySettingsPatch(current, { theme: 'light' })).toEqual({
      ...current,
      theme: 'light'
    })
  })

  it('正しくない値は無視して今の値を残す', () => {
    expect(applySettingsPatch(current, { theme: 123, language: 'fr' })).toEqual(current)
  })

  it('知らない項目は保存しない', () => {
    expect(applySettingsPatch(current, { evil: true })).not.toHaveProperty('evil')
  })
})

describe('toSupportedLanguage', () => {
  it('OS の言語コードを対応言語に変える', () => {
    expect(toSupportedLanguage('ja-JP')).toBe('ja')
    expect(toSupportedLanguage('ja')).toBe('ja')
    expect(toSupportedLanguage('en-US')).toBe('en')
    expect(toSupportedLanguage('EN-gb')).toBe('en')
  })

  it('対応していない言語なら undefined', () => {
    expect(toSupportedLanguage('fr-FR')).toBeUndefined()
    expect(toSupportedLanguage('jam')).toBeUndefined()
    expect(toSupportedLanguage(undefined)).toBeUndefined()
  })
})

describe('resolveLanguage', () => {
  it('「自動」なら OS の言語を使う', () => {
    expect(resolveLanguage('system', 'ja')).toBe('ja')
    expect(resolveLanguage('system', 'en')).toBe('en')
  })

  it('指定があればそれを使う', () => {
    expect(resolveLanguage('en', 'ja')).toBe('en')
  })
})

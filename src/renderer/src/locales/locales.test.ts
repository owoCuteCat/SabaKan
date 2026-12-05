import { describe, expect, it } from 'vitest'
import ja from './ja.json'
import en from './en.json'

/** {"a": {"b": "..."}} → ["a.b"] */
function keysOf(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null
      ? keysOf(value, `${prefix}${key}.`)
      : [`${prefix}${key}`]
  )
}

/** "ステップ {{current}} / {{total}}" → ["current", "total"] */
function placeholdersOf(text: string): string[] {
  return [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort()
}

function valueAt(obj: object, path: string): string {
  return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], obj) as string
}

describe('翻訳ファイル', () => {
  it('日本語と英語で同じキーがそろっている', () => {
    expect(keysOf(en).sort()).toEqual(keysOf(ja).sort())
  })

  it('空の文言がない', () => {
    for (const key of keysOf(ja)) expect(valueAt(ja, key), `ja: ${key}`).not.toBe('')
    for (const key of keysOf(en)) expect(valueAt(en, key), `en: ${key}`).not.toBe('')
  })

  it('{{変数}} が両方の言語で一致している', () => {
    for (const key of keysOf(ja)) {
      expect(placeholdersOf(valueAt(en, key)), key).toEqual(placeholdersOf(valueAt(ja, key)))
    }
  })
})

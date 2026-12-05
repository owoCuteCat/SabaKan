import { describe, expect, it } from 'vitest'
import { defaultServersRoot, isAsciiPath } from './paths'

describe('defaultServersRoot', () => {
  it('ユーザー名が半角英数字ならホームの下', () => {
    expect(defaultServersRoot('C:\\Users\\steve')).toBe('C:\\Users\\steve\\SabaKan\\servers')
  })

  it('ユーザー名に日本語があれば C:\\SabaKan\\servers', () => {
    expect(defaultServersRoot('C:\\Users\\太郎')).toBe('C:\\SabaKan\\servers')
  })
})

describe('isAsciiPath', () => {
  it('日本語を含むかどうか', () => {
    expect(isAsciiPath('C:\\Users\\Taro Yamada\\a-b_c')).toBe(true)
    expect(isAsciiPath('C:\\Users\\太郎')).toBe(false)
  })
})

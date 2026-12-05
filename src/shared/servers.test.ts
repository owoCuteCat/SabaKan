import { describe, expect, it } from 'vitest'
import { formatAddress, formatUuid, isValidIp, isValidPlayerName, memoryLimits } from './servers'

describe('memoryLimits', () => {
  it('16GB の PC なら 4GB をすすめる', () => {
    expect(memoryLimits(16 * 1024)).toEqual({ min: 1024, max: 14 * 1024, recommended: 4096 })
  })

  it('8GB の PC なら 2GB をすすめる', () => {
    expect(memoryLimits(8 * 1024).recommended).toBe(2048)
  })

  it('メモリが少ない PC でも 1GB は選べる', () => {
    expect(memoryLimits(2048)).toEqual({ min: 1024, max: 1024, recommended: 1024 })
  })

  it('おすすめ値は上限を超えない', () => {
    const r = memoryLimits(5 * 1024)
    expect(r.recommended).toBeLessThanOrEqual(r.max)
  })

  it('上限は 512MB 単位・最大 32GB', () => {
    expect(memoryLimits(15_900).max % 512).toBe(0)
    expect(memoryLimits(128 * 1024).max).toBe(32768)
  })
})

describe('isValidPlayerName', () => {
  it('英数字と _ の 3〜16 文字なら OK', () => {
    expect(isValidPlayerName('Steve')).toBe(true)
    expect(isValidPlayerName('a_b')).toBe(true)
    expect(isValidPlayerName('abcdefghijklmnop')).toBe(true)
  })

  it('それ以外は NG', () => {
    expect(isValidPlayerName('ab')).toBe(false)
    expect(isValidPlayerName('abcdefghijklmnopq')).toBe(false)
    expect(isValidPlayerName('すてぃーぶ')).toBe(false)
    expect(isValidPlayerName('../evil')).toBe(false)
    expect(isValidPlayerName('a b c')).toBe(false)
  })
})

describe('formatUuid', () => {
  it('ハイフンを入れる', () => {
    expect(formatUuid('069a79f444e94726a5befca90e38aaf5')).toBe(
      '069a79f4-44e9-4726-a5be-fca90e38aaf5'
    )
  })

  it('すでにハイフン付きでもよい', () => {
    expect(formatUuid('069A79F4-44E9-4726-A5BE-FCA90E38AAF5')).toBe(
      '069a79f4-44e9-4726-a5be-fca90e38aaf5'
    )
  })

  it('UUID でなければエラー', () => {
    expect(() => formatUuid('nope')).toThrow()
  })
})

describe('formatAddress', () => {
  it('25565 ならポートを省く', () => {
    expect(formatAddress('192.168.1.10', 25565)).toBe('192.168.1.10')
    expect(formatAddress('192.168.1.10', 25570)).toBe('192.168.1.10:25570')
  })
})

describe('isValidIp', () => {
  it('IPv4 と IPv6 を受け付ける', () => {
    expect(isValidIp('203.0.113.5')).toBe(true)
    expect(isValidIp('2001:db8::1')).toBe(true)
  })

  it('形の違うものは受け付けない', () => {
    expect(isValidIp('256.0.0.1')).toBe(false)
    expect(isValidIp('1.2.3')).toBe(false)
    expect(isValidIp('Notch')).toBe(false)
    expect(isValidIp('1.2.3.4; op Notch')).toBe(false)
  })
})

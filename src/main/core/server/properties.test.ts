import { describe, expect, it } from 'vitest'
import { parseProperties, serializeProperties } from './properties'

describe('parseProperties', () => {
  it('Minecraft が書き出す形を読める', () => {
    const props = parseProperties(
      [
        '#Minecraft server properties',
        '#Mon Jan 01 00:00:00 JST 2026',
        'server-port=25565',
        'motd=A Minecraft Server',
        'level-seed=',
        'max-players=20'
      ].join('\r\n')
    )
    expect(props.get('server-port')).toBe('25565')
    expect(props.get('motd')).toBe('A Minecraft Server')
    expect(props.get('level-seed')).toBe('')
    expect(props.get('max-players')).toBe('20')
    expect(props.size).toBe(4)
  })

  it('\\uXXXX とエスケープを戻す', () => {
    const props = parseProperties('motd=\\u307F\\u3093\\u306A\\u306E\\u9BD6 \\\\o/\nkey\\=x=1')
    expect(props.get('motd')).toBe('みんなの鯖 \\o/')
    expect(props.get('key=x')).toBe('1')
  })

  it(': や空白の区切り、行の続きも読める', () => {
    const props = parseProperties('a: 1\nb 2\nc=multi \\\n    line')
    expect(props.get('a')).toBe('1')
    expect(props.get('b')).toBe('2')
    expect(props.get('c')).toBe('multi line')
  })
})

describe('serializeProperties', () => {
  it('日本語は \\uXXXX にして書く', () => {
    const text = serializeProperties([['motd', 'みんなの鯖']], 'created by SabaKan')
    expect(text).toBe('#created by SabaKan\nmotd=\\u307F\\u3093\\u306A\\u306E\\u9BD6\n')
  })

  it('書いたものを読み直すと同じ値に戻る', () => {
    const entries: [string, string][] = [
      ['motd', ' 先頭の空白 #と=と:'],
      ['white-list', 'true'],
      ['weird key', 'a\\b\nc'],
      ['emoji', '🐟']
    ]
    const parsed = parseProperties(serializeProperties(entries))
    expect([...parsed]).toEqual(entries)
  })
})

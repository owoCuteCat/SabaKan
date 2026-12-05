import { describe, expect, it } from 'vitest'
import { levelOf, parseLogEvent } from './log-parser'

describe('parseLogEvent', () => {
  it('起動完了を見つける（新旧どちらの書き方も）', () => {
    expect(
      parseLogEvent('[12:03:11] [Server thread/INFO]: Done (4.213s)! For help, type "help"')
    ).toEqual({ type: 'done' })
    expect(
      parseLogEvent('[12:03:11] [Server thread/INFO]: Done (4,213s)! For help, type "help" or "?"')
    ).toEqual({ type: 'done' })
  })

  it('プレイヤーの参加・退出を見つける', () => {
    expect(parseLogEvent('[12:05:40] [Server thread/INFO]: Steve joined the game')).toEqual({
      type: 'join',
      name: 'Steve'
    })
    expect(parseLogEvent('[12:06:40] [Server thread/INFO]: Alex_01 left the game')).toEqual({
      type: 'leave',
      name: 'Alex_01'
    })
  })

  it('26.x の書き方（System chat:）と、ログイン・切断の行も見つける', () => {
    const log = [
      '[22:52:06] [Server thread/INFO]: owoCuteCat[/127.0.0.1:57817] logged in with entity id 21 at (6.5, 75.0, 11.5)',
      '[22:52:06] [Server thread/INFO]: System chat: owoCuteCat joined the game',
      '[22:52:20] [Server thread/INFO]: owoCuteCat lost connection: Disconnected',
      '[22:52:20] [Server thread/INFO]: System chat: owoCuteCat left the game'
    ].map(parseLogEvent)
    expect(log).toEqual([
      { type: 'join', name: 'owoCuteCat' },
      { type: 'join', name: 'owoCuteCat' },
      { type: 'leave', name: 'owoCuteCat' },
      { type: 'leave', name: 'owoCuteCat' }
    ])
  })

  it('ログイン前に切れた接続は数えない', () => {
    expect(
      parseLogEvent('[12:00:00] [Server thread/INFO]: /127.0.0.1:50000 lost connection: Timed out')
    ).toBeNull()
  })

  it('チャットのいたずらには反応しない', () => {
    expect(parseLogEvent('[12:05:40] [Server thread/INFO]: <Steve> Bob joined the game')).toBeNull()
    expect(
      parseLogEvent('[12:05:40] [Server thread/INFO]: [Not Secure] <Steve> Bob left the game')
    ).toBeNull()
  })

  it('関係ない行は null', () => {
    expect(parseLogEvent('[12:00:00] [Server thread/INFO]: Preparing spawn area: 83%')).toBeNull()
  })
})

describe('levelOf', () => {
  it('ログの重要度を見分ける', () => {
    expect(levelOf('[12:00:00] [Server thread/INFO]: hello')).toBe('info')
    expect(levelOf('[12:00:00] [Server thread/WARN]: careful')).toBe('warn')
    expect(levelOf('[12:00:00] [Server thread/ERROR]: boom')).toBe('error')
    expect(levelOf('[12:00:00 FATAL]: boom')).toBe('error')
    expect(levelOf('Starting net.minecraft.server.Main')).toBe('other')
  })
})

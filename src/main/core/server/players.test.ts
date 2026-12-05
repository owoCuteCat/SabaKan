import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  editPlayerFile,
  formatBanDate,
  isAlreadyApplied,
  offlineUuid,
  playerCommand,
  readPlayerLists
} from './players'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sabakan-players-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})
const readJson = (file: string): unknown => JSON.parse(readFileSync(join(dir, file), 'utf8'))

const notch = { id: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Notch' }
const jeb = { id: '853c80ef-3c37-49fd-aa49-938b674adae6', name: 'jeb_' }

describe('offlineUuid', () => {
  it('Minecraft のオフラインモードと同じ UUID を作る', () => {
    expect(offlineUuid('Notch')).toBe('b50ad385-829d-3141-a216-7e7d7539ba7f')
  })
})

describe('formatBanDate', () => {
  it('Minecraft と同じ形で書く', () => {
    expect(formatBanDate(new Date(2026, 11, 5, 9, 3, 7))).toMatch(/^2026-12-05 09:03:07 [+-]\d{4}$/)
  })
})

describe('readPlayerLists', () => {
  it('ファイルがなくても空の一覧を返す', async () => {
    expect(await readPlayerLists(dir)).toEqual({
      whitelistEnabled: false,
      onlineMode: true,
      whitelist: [],
      ops: [],
      bannedPlayers: [],
      bannedIps: []
    })
  })

  it('設定とファイルを読む（壊れたファイルは空として扱う）', async () => {
    writeFileSync(join(dir, 'server.properties'), 'white-list=true\nonline-mode=false\n')
    writeFileSync(join(dir, 'whitelist.json'), JSON.stringify([{ uuid: notch.id, name: 'Notch' }]))
    writeFileSync(join(dir, 'ops.json'), '{ broken')
    const lists = await readPlayerLists(dir)
    expect(lists.whitelistEnabled).toBe(true)
    expect(lists.onlineMode).toBe(false)
    expect(lists.whitelist).toEqual([{ name: 'Notch', uuid: notch.id }])
    expect(lists.ops).toEqual([])
  })
})

describe('editPlayerFile', () => {
  it('ホワイトリストに追加・削除する（名前の大文字小文字は区別しない）', async () => {
    await editPlayerFile(dir, { list: 'whitelist', action: 'add', target: 'Notch' }, notch)
    await editPlayerFile(dir, { list: 'whitelist', action: 'add', target: 'jeb_' }, jeb)
    // 同じ人をもう一度追加しても増えない
    await editPlayerFile(dir, { list: 'whitelist', action: 'add', target: 'Notch' }, notch)
    expect(readJson('whitelist.json')).toEqual([
      { uuid: jeb.id, name: 'jeb_' },
      { uuid: notch.id, name: 'Notch' }
    ])
    await editPlayerFile(dir, { list: 'whitelist', action: 'remove', target: 'notch' }, null)
    expect(readJson('whitelist.json')).toEqual([{ uuid: jeb.id, name: 'jeb_' }])
  })

  it('OP はレベル 4 で追加する', async () => {
    await editPlayerFile(dir, { list: 'ops', action: 'add', target: 'Notch' }, notch)
    expect(readJson('ops.json')).toEqual([
      { uuid: notch.id, name: 'Notch', level: 4, bypassesPlayerLimit: false }
    ])
  })

  it('BAN には日時と理由を書く', async () => {
    const now = new Date(2026, 11, 5, 21, 0, 0)
    await editPlayerFile(
      dir,
      { list: 'bannedPlayers', action: 'add', target: 'Notch', reason: '荒らし' },
      notch,
      now
    )
    await editPlayerFile(
      dir,
      { list: 'bannedIps', action: 'add', target: '203.0.113.5' },
      null,
      now
    )
    expect(readJson('banned-players.json')).toEqual([
      {
        uuid: notch.id,
        name: 'Notch',
        created: formatBanDate(now),
        source: 'Server',
        expires: 'forever',
        reason: '荒らし'
      }
    ])
    expect(readJson('banned-ips.json')).toEqual([
      {
        ip: '203.0.113.5',
        created: formatBanDate(now),
        source: 'Server',
        expires: 'forever',
        reason: 'Banned by an operator.'
      }
    ])
    await editPlayerFile(dir, { list: 'bannedIps', action: 'remove', target: '203.0.113.5' }, null)
    expect(readJson('banned-ips.json')).toEqual([])
  })
})

describe('isAlreadyApplied', () => {
  it('もう同じ状態なら true', async () => {
    writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ uuid: notch.id, name: 'Notch' }]))
    const lists = await readPlayerLists(dir)
    expect(isAlreadyApplied(lists, { list: 'ops', action: 'add', target: 'NOTCH' })).toBe(true)
    expect(isAlreadyApplied(lists, { list: 'ops', action: 'remove', target: 'jeb_' })).toBe(true)
    expect(isAlreadyApplied(lists, { list: 'ops', action: 'remove', target: 'Notch' })).toBe(false)
    expect(isAlreadyApplied(lists, { list: 'bannedIps', action: 'add', target: '1.2.3.4' })).toBe(
      false
    )
  })
})

describe('playerCommand', () => {
  it('動いているサーバーに送るコマンドを作る', () => {
    expect(playerCommand({ list: 'whitelist', action: 'add', target: 'Notch' })).toBe(
      'whitelist add Notch'
    )
    expect(playerCommand({ list: 'ops', action: 'remove', target: 'Notch' })).toBe('deop Notch')
    expect(
      playerCommand({ list: 'bannedPlayers', action: 'add', target: 'Notch', reason: 'griefing' })
    ).toBe('ban Notch griefing')
    expect(playerCommand({ list: 'bannedPlayers', action: 'remove', target: 'Notch' })).toBe(
      'pardon Notch'
    )
    expect(playerCommand({ list: 'bannedIps', action: 'add', target: '203.0.113.5' })).toBe(
      'ban-ip 203.0.113.5'
    )
  })
})

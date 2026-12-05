import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseProperties } from './properties'
import {
  readPropertiesFile,
  updatePropertiesFile,
  validateProperty,
  worldExists
} from './server-settings'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sabakan-settings-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('validateProperty', () => {
  it('正しい値は通す', () => {
    expect(() => validateProperty('server-port', '25566')).not.toThrow()
    expect(() => validateProperty('difficulty', 'hard')).not.toThrow()
    expect(() => validateProperty('pvp', 'false')).not.toThrow()
    expect(() => validateProperty('motd', 'みんなの §6サーバー')).not.toThrow()
    expect(() => validateProperty('level-seed', '')).not.toThrow()
  })

  it('範囲外・形の違う値は止める', () => {
    expect(() => validateProperty('server-port', '70000')).toThrow()
    expect(() => validateProperty('server-port', '25565a')).toThrow()
    expect(() => validateProperty('view-distance', '1')).toThrow()
    expect(() => validateProperty('difficulty', 'impossible')).toThrow()
    expect(() => validateProperty('pvp', 'yes')).toThrow()
  })

  it('改行や変なキーは受け付けない', () => {
    expect(() => validateProperty('motd', 'a\nop=Notch')).toThrow()
    expect(() => validateProperty('bad key', 'x')).toThrow()
    expect(() => validateProperty('=x', 'x')).toThrow()
  })
})

describe('updatePropertiesFile', () => {
  it('変えた項目だけを書き換え、ほかの項目と順番は残す', async () => {
    writeFileSync(
      join(dir, 'server.properties'),
      '#comment\nmotd=old\nserver-port=25565\nrcon.password=secret\n'
    )
    await updatePropertiesFile(dir, { motd: '新しい説明', 'max-players': '8' })
    const text = readFileSync(join(dir, 'server.properties'), 'utf8')
    expect([...parseProperties(text).entries()]).toEqual([
      ['motd', '新しい説明'],
      ['server-port', '25565'],
      ['rcon.password', 'secret'],
      ['max-players', '8']
    ])
  })

  it('間違った値があれば、何も書き換えない', async () => {
    writeFileSync(join(dir, 'server.properties'), 'motd=old\n')
    await expect(updatePropertiesFile(dir, { motd: 'new', 'server-port': '0' })).rejects.toThrow()
    expect((await readPropertiesFile(dir)).get('motd')).toBe('old')
  })
})

describe('worldExists', () => {
  it('level-name のフォルダに level.dat があるか', async () => {
    const props = new Map([['level-name', 'myworld']])
    expect(worldExists(dir, props)).toBe(false)
    mkdirSync(join(dir, 'myworld'))
    writeFileSync(join(dir, 'myworld', 'level.dat'), '')
    expect(worldExists(dir, props)).toBe(true)
    expect(worldExists(dir, new Map())).toBe(false)
  })
})

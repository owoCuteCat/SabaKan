import { describe, expect, it } from 'vitest'
import { log4jMitigation, supportedReleases, type Manifest } from './vanilla'

function entry(id: string, type = 'release'): Manifest['versions'][number] {
  return { id, type, url: `https://example.com/${id}.json`, releaseTime: '', sha1: '' }
}

describe('supportedReleases', () => {
  it('1.16.5 以降の正式版だけを新しい順で返す', () => {
    const manifest: Manifest = {
      latest: { release: '26.1', snapshot: '26w10a' },
      versions: [
        entry('26w10a', 'snapshot'),
        entry('26.1'),
        entry('1.21.11'),
        entry('1.17'),
        entry('1.16.5'),
        entry('1.16.4'),
        entry('20w14infinite', 'snapshot'),
        entry('1.12.2')
      ]
    }
    expect(supportedReleases(manifest).map((v) => v.id)).toEqual([
      '26.1',
      '1.21.11',
      '1.17',
      '1.16.5'
    ])
  })
})

describe('log4jMitigation', () => {
  it('1.16.5 は Mojang の設定ファイルを使う', () => {
    const m = log4jMitigation('1.16.5')
    expect(m.jvmArgs).toEqual(['-Dlog4j.configurationFile=log4j2_112-116.xml'])
    expect(m.configFile?.url).toMatch(/^https:\/\//)
  })

  it('1.17〜1.18 は起動オプションだけ', () => {
    for (const v of ['1.17', '1.17.1', '1.18']) {
      expect(log4jMitigation(v)).toEqual({ jvmArgs: ['-Dlog4j2.formatMsgNoLookups=true'] })
    }
  })

  it('1.18.1 以降は何もしない', () => {
    for (const v of ['1.18.1', '1.18.2', '1.21.4', '26.1']) {
      expect(log4jMitigation(v)).toEqual({ jvmArgs: [] })
    }
  })
})

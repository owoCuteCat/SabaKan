import { existsSync } from 'fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  backupFileName,
  createBackup,
  listBackups,
  parseBackupName,
  pruneBackups,
  restoreBackup
} from './backups'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sabakan-backup-'))
  await mkdir(join(dir, 'world', 'region'), { recursive: true })
  await writeFile(join(dir, 'world', 'level.dat'), 'v1')
  await writeFile(join(dir, 'world', 'session.lock'), 'lock')
  await writeFile(join(dir, 'server.properties'), 'level-name=world\n')
  await writeFile(join(dir, 'ops.json'), '[]')
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('backups', () => {
  it('ファイル名に日時と種類を入れ、読み戻せる', () => {
    const name = backupFileName(new Date(2026, 11, 5, 9, 3, 7), 'auto')
    expect(name).toBe('backup-2026-12-05_09-03-07-auto.zip')
    expect(parseBackupName(name)).toEqual({
      kind: 'auto',
      createdAt: new Date(2026, 11, 5, 9, 3, 7).toISOString()
    })
    expect(parseBackupName('backup-2026-12-05_09-03-07-2-manual.zip')?.kind).toBe('manual')
    expect(parseBackupName('../evil.zip')).toBeNull()
  })

  it('作って、戻すと前の状態になる（session.lock は入れない）', async () => {
    const info = await createBackup(dir, 'manual', new Date(2026, 0, 1, 0, 0, 0))
    expect(info.size).toBeGreaterThan(0)

    await writeFile(join(dir, 'world', 'level.dat'), 'v2')
    await writeFile(join(dir, 'world', 'region', 'r.0.0.mca'), 'new chunk')
    await restoreBackup(dir, info.file)

    expect(await readFile(join(dir, 'world', 'level.dat'), 'utf8')).toBe('v1')
    // バックアップのあとにできたチャンクは消える
    expect(existsSync(join(dir, 'world', 'region', 'r.0.0.mca'))).toBe(false)
    expect(existsSync(join(dir, 'world', 'session.lock'))).toBe(false)
    expect(existsSync(join(dir, 'backups', info.file))).toBe(true)
  })

  it('自動のものは keep 個だけ残し、手動のものは残す', async () => {
    for (let i = 0; i < 4; i++) await createBackup(dir, 'auto', new Date(2026, 0, 1, 0, 0, i))
    await createBackup(dir, 'manual', new Date(2026, 0, 1, 0, 0, 0))
    await pruneBackups(dir, 2)
    const kinds = (await listBackups(dir)).map((b) => `${b.createdAt.slice(17, 19)}:${b.kind}`)
    expect(kinds).toEqual(['03:auto', '02:auto', '00:manual'])
  })

  it('同じ時刻に2回取っても上書きしない', async () => {
    const now = new Date(2026, 0, 1, 0, 0, 0)
    const a = await createBackup(dir, 'manual', now)
    const b = await createBackup(dir, 'manual', now)
    expect(a.file).not.toBe(b.file)
  })

  it('おかしな名前は戻さない', async () => {
    await expect(restoreBackup(dir, '../../x.zip')).rejects.toThrow()
  })
})

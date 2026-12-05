import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withZip, writeZip } from './zip'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sabakan-zip-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('zip', () => {
  it('書いた zip を読み戻せる（日本語の名前・大きなファイルも）', async () => {
    const big = 'x'.repeat(200_000)
    const file = join(dir, 'a.zip')
    await writeFile(
      file,
      writeZip([
        { name: 'fabric.mod.json', data: '{"id":"demo"}' },
        { name: 'overrides/config/日本語.txt', data: 'こんにちは' },
        { name: 'big.txt', data: big }
      ])
    )
    await withZip(file, async (zip) => {
      expect(zip.names()).toEqual(['fabric.mod.json', 'overrides/config/日本語.txt', 'big.txt'])
      expect(await zip.readText('fabric.mod.json')).toBe('{"id":"demo"}')
      expect(await zip.readText('overrides/config/日本語.txt')).toBe('こんにちは')
      expect(await zip.readText('big.txt')).toBe(big)
      expect(await zip.read('missing')).toBeNull()
    })
  })

  it('大きすぎるファイルは読まない', async () => {
    const file = join(dir, 'b.zip')
    await writeFile(file, writeZip([{ name: 'big.txt', data: 'y'.repeat(10_000) }]))
    await withZip(file, async (zip) => {
      await expect(zip.read('big.txt', 100)).rejects.toThrow()
    })
  })

  it('zip でないファイルはエラー', async () => {
    const file = join(dir, 'c.zip')
    await writeFile(file, 'hello')
    await expect(withZip(file, async () => undefined)).rejects.toThrow('not a zip')
  })
})

/**
 * zip（jar / mrpack）を読み書きする小さな部品。
 * Mod の jar から fabric.mod.json などを読むためと、友達用の .mrpack を作るために使う。
 * 大きなファイル（ワールドのバックアップ）は archive.ts の tar.exe を使う。
 */
import { open, type FileHandle } from 'fs/promises'
import { crc32, deflateRawSync, inflateRawSync } from 'zlib'

interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  size: number
  offset: number
}

const EOCD = 0x06054b50
const EOCD64_LOCATOR = 0x07064b50
const EOCD64 = 0x06064b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50
const MAX32 = 0xffffffff

/** 1つのファイルを読むときの上限（壊れた zip や zip 爆弾で固まらないように） */
const DEFAULT_MAX_READ = 64 * 1024 * 1024

/** zip の中身の読み出し元（ファイル、またはメモリ上のデータ） */
interface Source {
  size: number
  readAt(position: number, length: number): Promise<Buffer>
  close(): Promise<void>
}

function fileSource(fh: FileHandle, size: number): Source {
  return {
    size,
    async readAt(position, length) {
      const buffer = Buffer.alloc(length)
      const { bytesRead } = await fh.read(buffer, 0, length, position)
      return buffer.subarray(0, bytesRead)
    },
    close: () => fh.close()
  }
}

function bufferSource(data: Buffer): Source {
  return {
    size: data.length,
    readAt: async (position, length) => data.subarray(position, position + length),
    close: async () => undefined
  }
}

export class ZipReader {
  private constructor(
    private readonly source: Source,
    readonly entries: Map<string, ZipEntry>
  ) {}

  static async open(path: string): Promise<ZipReader> {
    const fh = await open(path, 'r')
    try {
      const source = fileSource(fh, (await fh.stat()).size)
      return new ZipReader(source, await readCentralDirectory(source))
    } catch (error) {
      await fh.close()
      throw error
    }
  }

  /** メモリ上の zip を開く（jar の中に入っている jar を読むときに使う） */
  static async fromBuffer(data: Buffer): Promise<ZipReader> {
    const source = bufferSource(data)
    return new ZipReader(source, await readCentralDirectory(source))
  }

  names(): string[] {
    return [...this.entries.keys()]
  }

  has(name: string): boolean {
    return this.entries.has(name)
  }

  /** 中のファイルを読む（ないときは null） */
  async read(name: string, maxSize = DEFAULT_MAX_READ): Promise<Buffer | null> {
    const entry = this.entries.get(name)
    if (!entry) return null
    if (entry.size > maxSize || entry.compressedSize > maxSize) {
      throw new Error(`zip entry too large: ${name}`)
    }
    const header = await this.source.readAt(entry.offset, 30)
    if (header.length < 30 || header.readUInt32LE(0) !== LOCAL) {
      throw new Error(`bad local header: ${name}`)
    }
    const start = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
    const data = await this.source.readAt(start, entry.compressedSize)
    if (entry.method === 0) return data
    if (entry.method === 8) return inflateRawSync(data, { maxOutputLength: maxSize })
    throw new Error(`unsupported zip method ${entry.method}: ${name}`)
  }

  async readText(name: string, maxSize?: number): Promise<string | null> {
    const data = await this.read(name, maxSize)
    if (!data) return null
    const text = data.toString('utf8')
    // 先頭の BOM（U+FEFF）を取り除く
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  }

  close(): Promise<void> {
    return this.source.close()
  }
}

/** zip を開いて fn を実行し、必ず閉じる */
export async function withZip<T>(path: string, fn: (zip: ZipReader) => Promise<T>): Promise<T> {
  const zip = await ZipReader.open(path)
  try {
    return await fn(zip)
  } finally {
    await zip.close()
  }
}

async function readCentralDirectory(source: Source): Promise<Map<string, ZipEntry>> {
  const { size } = source
  const tailLength = Math.min(size, 22 + 0xffff)
  const tail = await source.readAt(size - tailLength, tailLength)
  let eocd = -1
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === EOCD) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('not a zip file')

  let count = tail.readUInt16LE(eocd + 10)
  let cdSize = tail.readUInt32LE(eocd + 12)
  let cdOffset = tail.readUInt32LE(eocd + 16)
  if (cdOffset === MAX32 || cdSize === MAX32 || count === 0xffff) {
    // zip64
    const locator = eocd - 20
    if (locator < 0 || tail.readUInt32LE(locator) !== EOCD64_LOCATOR) {
      throw new Error('bad zip64 locator')
    }
    const record = await source.readAt(Number(tail.readBigUInt64LE(locator + 8)), 56)
    if (record.readUInt32LE(0) !== EOCD64) throw new Error('bad zip64 record')
    count = Number(record.readBigUInt64LE(32))
    cdSize = Number(record.readBigUInt64LE(40))
    cdOffset = Number(record.readBigUInt64LE(48))
  }
  if (cdSize > 256 * 1024 * 1024) throw new Error('zip directory too large')

  const cd = await source.readAt(cdOffset, cdSize)
  const entries = new Map<string, ZipEntry>()
  let p = 0
  for (let i = 0; i < count && p + 46 <= cd.length; i++) {
    if (cd.readUInt32LE(p) !== CENTRAL) throw new Error('bad central directory')
    const flags = cd.readUInt16LE(p + 8)
    const method = cd.readUInt16LE(p + 10)
    let compressedSize = cd.readUInt32LE(p + 20)
    let uncompressed = cd.readUInt32LE(p + 24)
    const nameLength = cd.readUInt16LE(p + 28)
    const extraLength = cd.readUInt16LE(p + 30)
    const commentLength = cd.readUInt16LE(p + 32)
    let offset = cd.readUInt32LE(p + 42)
    const name = cd.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nameLength)

    // zip64 の追加情報（大きさや位置が 32bit に収まらないとき）
    let e = p + 46 + nameLength
    const extraEnd = e + extraLength
    while (e + 4 <= extraEnd) {
      const id = cd.readUInt16LE(e)
      const len = cd.readUInt16LE(e + 2)
      if (id === 0x0001) {
        let q = e + 4
        if (uncompressed === MAX32) {
          uncompressed = Number(cd.readBigUInt64LE(q))
          q += 8
        }
        if (compressedSize === MAX32) {
          compressedSize = Number(cd.readBigUInt64LE(q))
          q += 8
        }
        if (offset === MAX32) offset = Number(cd.readBigUInt64LE(q))
      }
      e += 4 + len
    }

    if (!name.endsWith('/')) {
      entries.set(name, { name, method, compressedSize, size: uncompressed, offset })
    }
    p = extraEnd + commentLength
  }
  return entries
}

/** 小さな zip をメモリ上で作る（.mrpack の書き出し用。zip64 は使わない） */
export function writeZip(files: { name: string; data: Buffer | string }[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const raw = typeof file.data === 'string' ? Buffer.from(file.data, 'utf8') : file.data
    const compressed = deflateRawSync(raw)
    const name = Buffer.from(file.name, 'utf8')
    const crc = crc32(raw)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(LOCAL, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, compressed)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(CENTRAL, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x800, 8)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(compressed.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)

    offset += 30 + name.length + compressed.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(EOCD, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

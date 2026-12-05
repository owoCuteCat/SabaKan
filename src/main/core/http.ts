import { createHash } from 'crypto'
import { createWriteStream } from 'fs'
import { mkdir, readFile, rename, rm, writeFile } from 'fs/promises'
import { once } from 'events'
import { dirname } from 'path'
import { SabakanError } from './errors'

let userAgent = 'SabaKan'

export function configureHttp(options: { userAgent: string }): void {
  userAgent = options.userAgent
}

function assertHttps(url: string): void {
  if (!url.startsWith('https://'))
    throw new SabakanError('network', `refusing non-https url: ${url}`)
}

/** GET して Response を返す（https のみ・タイムアウト付き） */
export async function httpGet(url: string, timeoutMs = 15_000): Promise<Response> {
  assertHttps(url)
  try {
    return await fetch(url, {
      headers: { 'User-Agent': userAgent },
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch (error) {
    throw new SabakanError('network', `${url}: ${(error as Error).message}`)
  }
}

export async function fetchText(url: string): Promise<string> {
  const res = await httpGet(url)
  if (!res.ok) throw new SabakanError('network', `HTTP ${res.status} ${url}`)
  return res.text()
}

export async function fetchJson<T>(url: string): Promise<T> {
  return JSON.parse(await fetchText(url)) as T
}

/** JSON を POST して、JSON を受け取る（https のみ） */
export async function postJson<T>(url: string, body: unknown, timeoutMs = 15_000): Promise<T> {
  assertHttps(url)
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'User-Agent': userAgent, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch (error) {
    throw new SabakanError('network', `${url}: ${(error as Error).message}`)
  }
  if (!res.ok) throw new SabakanError('network', `HTTP ${res.status} ${url}`)
  return (await res.json()) as T
}

/** 取得できたらキャッシュに保存し、オフラインのときはキャッシュを使う */
export async function fetchJsonCached<T>(url: string, cacheFile: string): Promise<T> {
  try {
    const text = await fetchText(url)
    const value = JSON.parse(text) as T
    await mkdir(dirname(cacheFile), { recursive: true })
    await writeFile(cacheFile, text, 'utf8')
    return value
  } catch (error) {
    try {
      return JSON.parse(await readFile(cacheFile, 'utf8')) as T
    } catch {
      throw error
    }
  }
}

export function sha1Hex(text: string): string {
  return createHash('sha1').update(text).digest('hex')
}

export interface DownloadOptions {
  sha1?: string
  sha256?: string
  sha512?: string
  size?: number
  onProgress?(received: number, total: number | undefined): void
}

/** 一定時間データが届かなければ中断する */
const IDLE_TIMEOUT_MS = 30_000

async function downloadOnce(url: string, part: string, options: DownloadOptions): Promise<void> {
  const controller = new AbortController()
  let timer = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS)
  const out = createWriteStream(part)
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': userAgent },
      signal: controller.signal
    })
    if (!res.ok || !res.body) throw new SabakanError('network', `HTTP ${res.status} ${url}`)

    const total = Number(res.headers.get('content-length')) || options.size
    // いちばん強いハッシュで確かめる
    const algorithm = options.sha512
      ? 'sha512'
      : options.sha256
        ? 'sha256'
        : options.sha1
          ? 'sha1'
          : undefined
    const hash = algorithm ? createHash(algorithm) : undefined
    let received = 0

    for await (const chunk of res.body) {
      clearTimeout(timer)
      timer = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS)
      hash?.update(chunk)
      received += chunk.length
      if (!out.write(chunk)) await once(out, 'drain')
      options.onProgress?.(received, total)
    }

    if (hash) {
      const expected = (options.sha512 ?? options.sha256 ?? options.sha1)!.toLowerCase()
      const actual = hash.digest('hex')
      if (actual !== expected) {
        throw new SabakanError('checksum', `${url}: expected ${expected}, got ${actual}`)
      }
    }
  } finally {
    clearTimeout(timer)
    out.end()
    await once(out, 'close').catch(() => undefined)
  }
}

/**
 * ファイルをダウンロードし、ハッシュで中身を確かめてから置く。
 * 途中のファイルは .part として書き、完成したら名前を変える（壊れたファイルが残らないように）。
 */
export async function downloadFile(
  url: string,
  dest: string,
  options: DownloadOptions = {}
): Promise<void> {
  assertHttps(url)
  await mkdir(dirname(dest), { recursive: true })
  const part = `${dest}.part`
  let lastError: unknown
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await downloadOnce(url, part, options)
      await rename(part, dest)
      return
    } catch (error) {
      lastError = error
      // ハッシュ違いは何度やっても同じなのでやり直さない
      if (error instanceof SabakanError && error.code === 'checksum') break
    }
  }
  await rm(part, { force: true })
  if (lastError instanceof SabakanError) throw lastError
  throw new SabakanError('network', `${url}: ${(lastError as Error)?.message}`)
}

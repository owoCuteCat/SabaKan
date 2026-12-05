import { existsSync } from 'fs'
import { readdir, rename, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { extractZip } from '../archive'
import { SabakanError } from '../errors'
import { downloadFile, fetchJson } from '../http'
import { cacheDir, runtimesDir } from '../paths'

interface AdoptiumAsset {
  release_name: string
  binary: {
    package: { name: string; link: string; checksum: string; size: number }
  }
}

/**
 * Java の自動導入（Eclipse Temurin JRE）。
 * %LOCALAPPDATA%\SabaKan\runtimes\java-<バージョン> に入れ、PC のほかの Java には触れない。
 */
export class JavaManager {
  private readonly inflight = new Map<number, Promise<string>>()

  constructor(private readonly root = runtimesDir()) {}

  javaExe(major: number): string {
    return join(this.root, `java-${major}`, 'bin', 'java.exe')
  }

  isInstalled(major: number): boolean {
    return existsSync(this.javaExe(major))
  }

  /** 入っていなければダウンロードして、java.exe のパスを返す */
  ensure(major: number, onProgress?: (received: number, total?: number) => void): Promise<string> {
    if (this.isInstalled(major)) return Promise.resolve(this.javaExe(major))
    // 同じバージョンを同時に2回ダウンロードしない
    let task = this.inflight.get(major)
    if (!task) {
      task = this.install(major, onProgress).finally(() => this.inflight.delete(major))
      this.inflight.set(major, task)
    }
    return task
  }

  private async install(
    major: number,
    onProgress?: (received: number, total?: number) => void
  ): Promise<string> {
    const query = 'architecture=x64&image_type=jre&os=windows&vendor=eclipse'
    const assets = await fetchJson<AdoptiumAsset[]>(
      `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?${query}`
    )
    const asset = assets.find((a) => a.binary?.package?.name?.endsWith('.zip'))
    if (!asset) throw new SabakanError('javaFailed', `no Temurin JRE ${major} for windows x64`)
    const pkg = asset.binary.package

    const zip = join(cacheDir(), 'downloads', pkg.name)
    await downloadFile(pkg.link, zip, { sha256: pkg.checksum, size: pkg.size, onProgress })

    const staging = join(this.root, `.staging-${major}-${Date.now()}`)
    const target = join(this.root, `java-${major}`)
    try {
      await extractZip(zip, staging)
      // zip の中は "jdk-21.0.5+11-jre/bin/java.exe" のような形
      const top = (await readdir(staging)).find((name) =>
        existsSync(join(staging, name, 'bin', 'java.exe'))
      )
      if (!top) throw new SabakanError('javaFailed', `java.exe not found in ${pkg.name}`)
      await rm(target, { recursive: true, force: true })
      await rename(join(staging, top), target)
      await writeFile(
        join(target, 'sabakan-runtime.json'),
        JSON.stringify({ major, release: asset.release_name }, null, 2)
      )
    } finally {
      await rm(staging, { recursive: true, force: true })
      await rm(zip, { force: true })
    }
    return this.javaExe(major)
  }
}

/**
 * Mod の jar の中身（fabric.mod.json / mods.toml / neoforge.mods.toml）から、
 * 名前・バージョン・対応ローダー・クライアント専用かどうか・前提 Mod を読む。
 */
import type { ModLoaderKind } from '../../../shared/mods'
import { withZip, ZipReader } from '../zip'

export interface JarInfo {
  modId?: string
  name?: string
  version?: string
  loaders: ModLoaderKind[]
  /** クライアント専用（jar にそう書いてある、またはよく知られたクライアント専用 Mod） */
  clientOnly: boolean
  /** この jar で使えるようになる Mod ID（自分・別名・中に入っている jar の Mod） */
  provides: string[]
  /** サーバーで必ず必要な前提 Mod の ID */
  depends: string[]
}

/** メタデータのファイルを読むときの上限 */
const META_MAX = 1024 * 1024
/** jar の中の jar を読むときの上限 */
const NESTED_MAX = 64 * 1024 * 1024
/** jar の中の jar を何段までたどるか */
const NESTED_DEPTH = 2
const NESTED_COUNT = 200

/**
 * サーバーに入れても意味がない（入れると起動できないことがある）とよく知られた Mod の ID。
 * jar にも Modrinth にも印がない Mod（CurseForge だけで配られている古い版など）のため
 */
export const KNOWN_CLIENT_ONLY = new Set([
  'sodium',
  'iris',
  'oculus',
  'embeddium',
  'rubidium',
  'magnesium',
  'optifine',
  'optifabric',
  'indium',
  'sodium-extra',
  'sodiumextra',
  'reeses-sodium-options',
  'reeses_sodium_options',
  'sodiumdynamiclights',
  'lambdynlights',
  'continuity',
  'betterf3',
  'zoomify',
  'mousetweaks',
  'controlling',
  'fpsreducer',
  'legendarytooltips',
  'tooltipfix',
  'entity_model_features',
  'entity_texture_features',
  'notenoughanimations',
  'skinlayers3d',
  'modmenu'
])

const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : undefined

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(str).filter((s): s is string => !!s) : []

export interface FabricModJson {
  modId?: string
  name?: string
  version?: string
  clientOnly: boolean
  /** 別名（provides） */
  provides: string[]
  depends: string[]
  /** 中に入っている jar のパス */
  jars: string[]
}

export function parseFabricModJson(text: string): FabricModJson {
  let json: Record<string, unknown>
  try {
    // 一部の Mod は JSON の中に改行コードをそのまま入れているので、空白に置きかえてから読む
    json = JSON.parse(text.replace(/[\r\n\t]+/g, ' ')) as Record<string, unknown>
  } catch {
    return { clientOnly: false, provides: [], depends: [], jars: [] }
  }
  const depends =
    json.depends && typeof json.depends === 'object' && !Array.isArray(json.depends)
      ? Object.keys(json.depends)
      : []
  const jars = Array.isArray(json.jars)
    ? json.jars.map((j) => str((j as Record<string, unknown> | null)?.file)).filter(Boolean)
    : []
  return {
    modId: str(json.id),
    name: str(json.name),
    version: str(json.version),
    clientOnly: json.environment === 'client',
    provides: strings(json.provides),
    depends,
    jars: jars as string[]
  }
}

/** TOML の文字列の値を読む（key = "value" の形だけ。Mod の情報にはこれで足りる） */
function tomlString(block: string, key: string): string | undefined {
  const m = new RegExp(`^\\s*${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'm').exec(block)
  return str(m?.[1] ?? m?.[2])
}

function tomlBool(block: string, key: string): boolean | undefined {
  const m = new RegExp(`^\\s*${key}\\s*=\\s*(true|false)\\b`, 'm').exec(block)
  return m ? m[1] === 'true' : undefined
}

export interface ModsToml {
  modId?: string
  name?: string
  version?: string
  /** この jar に入っている Mod の ID（[[mods]] が複数あることもある） */
  modIds: string[]
  /** 依存先の Mod ID（必須かどうかに関係なく。forge / neoforge / minecraft など） */
  dependencies: string[]
  /** サーバーで必ず必要な依存先 */
  required: string[]
  /** Forge の clientSideOnly=true */
  clientSideOnly: boolean
}

/**
 * mods.toml / neoforge.mods.toml を読む。
 * requiredByDefault: NeoForge は type を書かなければ「必須」になる
 */
export function parseModsToml(text: string, requiredByDefault = false): ModsToml {
  // [[mods]] や [[dependencies.x]] などの見出しで区切る
  const sections: { header: string; body: string }[] = []
  let header = ''
  let body: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const h = /^\s*(\[\[?[^\]]+\]\]?)/.exec(line)
    if (h) {
      sections.push({ header, body: body.join('\n') })
      header = h[1].replace(/\s+/g, '')
      body = []
    } else {
      body.push(line)
    }
  }
  sections.push({ header, body: body.join('\n') })

  const mods = sections.filter((s) => s.header === '[[mods]]')
  const first = mods[0]?.body ?? ''
  const modIds = mods.map((s) => tomlString(s.body, 'modId')).filter((id): id is string => !!id)
  const dependencies: string[] = []
  const required: string[] = []
  for (const s of sections) {
    if (!/^\[\[dependencies\./.test(s.header)) continue
    const id = tomlString(s.body, 'modId')
    if (!id) continue
    dependencies.push(id)
    const type = tomlString(s.body, 'type')?.toLowerCase()
    const mandatory = tomlBool(s.body, 'mandatory')
    const side = tomlString(s.body, 'side')?.toUpperCase()
    const isRequired =
      type !== undefined
        ? type === 'required'
        : mandatory !== undefined
          ? mandatory
          : requiredByDefault
    if (isRequired && side !== 'CLIENT' && !modIds.includes(id)) required.push(id)
  }
  return {
    modId: modIds[0],
    name: tomlString(first, 'displayName'),
    version: tomlString(first, 'version'),
    modIds,
    dependencies,
    required,
    clientSideOnly: tomlBool(sections[0]?.body ?? '', 'clientSideOnly') === true
  }
}

async function manifestVersion(zip: ZipReader): Promise<string | undefined> {
  const manifest = await zip.readText('META-INF/MANIFEST.MF', META_MAX)
  return str(/^Implementation-Version:\s*(.+)$/m.exec(manifest ?? '')?.[1])
}

/** jar の中に入っている jar（Fabric の jars、Forge / NeoForge の jarjar）のパス */
async function nestedJars(zip: ZipReader, fabricJars: string[]): Promise<string[]> {
  const paths = [...fabricJars]
  const meta = await zip.readText('META-INF/jarjar/metadata.json', META_MAX).catch(() => null)
  if (meta) {
    try {
      const json = JSON.parse(meta) as { jars?: { path?: unknown }[] }
      for (const j of json.jars ?? []) {
        const path = str(j?.path)
        if (path) paths.push(path)
      }
    } catch {
      // 読めなければ無視する
    }
  }
  return [...new Set(paths)].filter((p) => zip.has(p)).slice(0, NESTED_COUNT)
}

async function readZipInfo(zip: ZipReader, depth: number): Promise<JarInfo> {
  const loaders: ModLoaderKind[] = []
  const provides = new Set<string>()
  const depends = new Set<string>()
  let info: Pick<JarInfo, 'modId' | 'name' | 'version' | 'clientOnly'> = { clientOnly: false }
  let fabricJars: string[] = []

  const fabric = await zip.readText('fabric.mod.json', META_MAX)
  if (fabric !== null) {
    loaders.push('fabric')
    const json = parseFabricModJson(fabric)
    info = {
      modId: json.modId,
      name: json.name,
      version: json.version,
      clientOnly: json.clientOnly
    }
    json.provides.forEach((id) => provides.add(id))
    json.depends.forEach((id) => depends.add(id))
    fabricJars = json.jars
  }
  if (zip.has('quilt.mod.json')) loaders.push('quilt')

  for (const [file, defaultLoader] of [
    ['META-INF/neoforge.mods.toml', 'neoforge'],
    ['META-INF/mods.toml', 'forge']
  ] as const) {
    const text = await zip.readText(file, META_MAX)
    if (text === null) continue
    const toml = parseModsToml(text, defaultLoader === 'neoforge')
    // NeoForge 1.20.2〜1.20.4 の Mod は mods.toml を使い、neoforge に依存している
    const loader =
      defaultLoader === 'forge' && toml.dependencies.includes('neoforge')
        ? 'neoforge'
        : defaultLoader
    if (!loaders.includes(loader)) loaders.push(loader)
    if (defaultLoader === 'forge' && toml.dependencies.includes('forge')) {
      if (!loaders.includes('forge')) loaders.push('forge')
    }
    toml.modIds.forEach((id) => provides.add(id))
    // Fabric と両対応の jar では、Fabric の前提 Mod だけを見る（混ぜると誤検知する）
    if (fabric === null) toml.required.forEach((id) => depends.add(id))
    if (!info.modId) {
      let version = toml.version
      if (!version || version.includes('${')) version = await manifestVersion(zip)
      info = { modId: toml.modId, name: toml.name, version, clientOnly: toml.clientSideOnly }
    } else if (toml.clientSideOnly) {
      info.clientOnly = true
    }
  }

  if (info.modId) provides.add(info.modId)
  if (info.modId && KNOWN_CLIENT_ONLY.has(info.modId)) info.clientOnly = true

  // 中に入っている jar の Mod も「入っている」ことにする（Fabric API の部品など）
  if (depth < NESTED_DEPTH) {
    for (const path of await nestedJars(zip, fabricJars)) {
      try {
        const data = await zip.read(path, NESTED_MAX)
        if (!data) continue
        const nested = await ZipReader.fromBuffer(data)
        const child = await readZipInfo(nested, depth + 1)
        child.provides.forEach((id) => provides.add(id))
      } catch {
        // 壊れた jar は無視する
      }
    }
  }
  for (const id of provides) depends.delete(id)
  return { ...info, loaders, provides: [...provides], depends: [...depends] }
}

export async function readJarInfo(path: string): Promise<JarInfo> {
  return withZip(path, (zip) => readZipInfo(zip, 0))
}

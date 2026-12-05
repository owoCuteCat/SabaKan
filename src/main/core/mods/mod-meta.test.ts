import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeZip } from '../zip'
import { parseFabricModJson, parseModsToml, readJarInfo } from './mod-meta'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sabakan-jar-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function jar(name: string, files: Record<string, string>): Promise<string> {
  const path = join(dir, name)
  await writeFile(
    path,
    writeZip(Object.entries(files).map(([file, data]) => ({ name: file, data })))
  )
  return path
}

const FORGE_TOML = `
modLoader="javafml"
loaderVersion="[47,)"
[[mods]]
modId="coolmod"
version="\${file.jarVersion}"
displayName="Cool Mod"
[[dependencies.coolmod]]
    modId="forge"
    mandatory=true
[[dependencies.coolmod]]
    modId="minecraft"
    mandatory=true
`

describe('mod-meta', () => {
  it('fabric.mod.json（クライアント専用の印も読む）', () => {
    expect(
      parseFabricModJson('{"id":"sodium","name":"Sodium","version":"0.6","environment":"client"}')
    ).toEqual({
      modId: 'sodium',
      name: 'Sodium',
      version: '0.6',
      clientOnly: true,
      provides: [],
      depends: [],
      jars: []
    })
    // 値の中に改行がそのまま入っている JSON も読める
    expect(parseFabricModJson('{"id":"a","description":"line1\nline2"}').modId).toBe('a')
    expect(parseFabricModJson('not json')).toEqual({
      clientOnly: false,
      provides: [],
      depends: [],
      jars: []
    })
  })

  it('mods.toml の最初の Mod と依存先', () => {
    expect(parseModsToml(FORGE_TOML)).toEqual({
      modId: 'coolmod',
      name: 'Cool Mod',
      version: '${file.jarVersion}',
      modIds: ['coolmod'],
      dependencies: ['forge', 'minecraft'],
      required: ['forge', 'minecraft'],
      clientSideOnly: false
    })
  })

  it('Forge の jar（バージョンは MANIFEST から）', async () => {
    const path = await jar('cool.jar', {
      'META-INF/mods.toml': FORGE_TOML,
      'META-INF/MANIFEST.MF': 'Manifest-Version: 1.0\r\nImplementation-Version: 1.2.3\r\n'
    })
    expect(await readJarInfo(path)).toEqual({
      modId: 'coolmod',
      name: 'Cool Mod',
      version: '1.2.3',
      loaders: ['forge'],
      clientOnly: false,
      provides: ['coolmod'],
      depends: ['forge', 'minecraft']
    })
  })

  it('NeoForge の jar', async () => {
    const path = await jar('neo.jar', {
      'META-INF/neoforge.mods.toml': '[[mods]]\nmodId="neo"\nversion="2.0"\n'
    })
    expect((await readJarInfo(path)).loaders).toEqual(['neoforge'])
  })

  it('Fabric と Forge の両方に対応した jar', async () => {
    const path = await jar('both.jar', {
      'fabric.mod.json': '{"id":"both","version":"1.0"}',
      'META-INF/mods.toml': FORGE_TOML
    })
    const info = await readJarInfo(path)
    expect(info.modId).toBe('both')
    expect(info.loaders).toEqual(['fabric', 'forge'])
  })

  it('Fabric の前提 Mod と別名', () => {
    const json = parseFabricModJson(
      JSON.stringify({
        id: 'chunky',
        provides: ['chunky-alias'],
        depends: { fabricloader: '*', 'fabric-api': '*' },
        recommends: { modmenu: '*' },
        jars: [{ file: 'META-INF/jars/lib.jar' }]
      })
    )
    expect(json.depends).toEqual(['fabricloader', 'fabric-api'])
    expect(json.provides).toEqual(['chunky-alias'])
    expect(json.jars).toEqual(['META-INF/jars/lib.jar'])
  })

  it('mods.toml：必須かどうかと side を見る', () => {
    const toml = `
clientSideOnly=true
[[mods]]
modId="a"
[[mods]]
modId="b"
[[dependencies.a]]
    modId="geckolib"
    mandatory=true
    side="BOTH"
[[dependencies.a]]
    modId="jei"
    mandatory=false
[[dependencies.a]]
    modId="clientlib"
    mandatory=true
    side="CLIENT"
[[dependencies.b]]
    modId="a"
    type="required"
[[dependencies.b]]
    modId="curios"
    type="optional"
[[dependencies.b]]
    modId="kotlinforforge"
`
    const forge = parseModsToml(toml)
    expect(forge.modIds).toEqual(['a', 'b'])
    expect(forge.required).toEqual(['geckolib'])
    expect(forge.clientSideOnly).toBe(true)
    // NeoForge は type を書かないと必須
    expect(parseModsToml(toml, true).required).toEqual(['geckolib', 'kotlinforforge'])
  })

  it('jar の中の jar の Mod も「入っている」とみなす', async () => {
    const inner = writeZip([
      { name: 'fabric.mod.json', data: '{"id":"fabric-api-base","provides":["fabric-base"]}' }
    ])
    const path = join(dir, 'api.jar')
    await writeFile(
      path,
      writeZip([
        {
          name: 'fabric.mod.json',
          data: JSON.stringify({
            id: 'fabric-api',
            depends: { 'fabric-api-base': '*', fabricloader: '*' },
            jars: [{ file: 'META-INF/jars/base.jar' }]
          })
        },
        { name: 'META-INF/jars/base.jar', data: inner }
      ])
    )
    const info = await readJarInfo(path)
    expect(info.provides.sort()).toEqual(['fabric-api', 'fabric-api-base', 'fabric-base'])
    // 中に入っている Mod は前提 Mod として数えない
    expect(info.depends).toEqual(['fabricloader'])
  })

  it('よく知られたクライアント専用 Mod は印がなくても見分ける', async () => {
    const path = await jar('embeddium.jar', {
      'META-INF/mods.toml': '[[mods]]\nmodId="embeddium"\nversion="1.0"\n'
    })
    expect((await readJarInfo(path)).clientOnly).toBe(true)
  })
})

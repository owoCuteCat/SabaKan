import { writeFile } from 'fs/promises'
import { join } from 'path'
import { DEFAULT_LAUNCH, type PlayerProfile, type ServerMeta } from '../../../shared/servers'
import { serializeProperties } from './properties'

/** java.exe に渡す引数（サーバーフォルダで実行する） */
export function buildLaunchArgs(meta: ServerMeta): string[] {
  const max = meta.memoryMB.max
  const min = Math.min(meta.memoryMB.min, max)
  return [
    `-Xms${min}M`,
    `-Xmx${max}M`,
    // ログやチャットの日本語が文字化けしないように、入出力を UTF-8 にそろえる
    '-Dfile.encoding=UTF-8',
    '-Dstdout.encoding=UTF-8',
    '-Dstderr.encoding=UTF-8',
    ...meta.extraJvmArgs,
    ...launchTargetArgs(meta),
    'nogui'
  ]
}

function launchTargetArgs(meta: ServerMeta): string[] {
  const target = meta.launch ?? DEFAULT_LAUNCH
  // Forge / NeoForge の win_args.txt は「@ファイル名」で渡すと、中身が引数として展開される
  return target.kind === 'argfile' ? [`@${target.path}`] : ['-jar', target.path]
}

/** 作成直後のサーバーフォルダに、最初の設定ファイルを書く */
export async function writeInitialFiles(
  dir: string,
  options: { name: string; owner: PlayerProfile | null; whitelist: boolean; agreedAt: Date }
): Promise<void> {
  await writeFile(
    join(dir, 'eula.txt'),
    [
      '#By changing the setting below to TRUE you are indicating your agreement to our EULA (https://aka.ms/MinecraftEULA).',
      `#Agreed by the server owner in SabaKan at ${options.agreedAt.toISOString()}`,
      'eula=true',
      ''
    ].join('\n'),
    'utf8'
  )

  // ここに書かない項目は、初回起動時に Minecraft が初期値で書き足す
  const props: [string, string][] = [
    ['motd', options.name],
    ['white-list', String(options.whitelist)],
    ['enforce-whitelist', String(options.whitelist)]
  ]
  await writeFile(
    join(dir, 'server.properties'),
    serializeProperties(props, 'Minecraft server properties (created by SabaKan)'),
    'utf8'
  )

  if (options.owner) {
    const { id: uuid, name } = options.owner
    await writeFile(join(dir, 'whitelist.json'), JSON.stringify([{ uuid, name }], null, 2))
    await writeFile(
      join(dir, 'ops.json'),
      JSON.stringify([{ uuid, name, level: 4, bypassesPlayerLimit: false }], null, 2)
    )
  }
}

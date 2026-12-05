/**
 * 設定画面から server.properties を読み書きする
 */
import { existsSync } from 'fs'
import { readFile, rename, writeFile } from 'fs/promises'
import { join } from 'path'
import { SabakanError } from '../errors'
import { parseProperties, serializeProperties } from './properties'

const PROPERTIES = 'server.properties'

const BOOLEAN_KEYS = new Set([
  'hardcore',
  'pvp',
  'allow-flight',
  'online-mode',
  'enable-command-block',
  'white-list',
  'enforce-whitelist',
  'force-gamemode',
  'allow-nether',
  'spawn-monsters',
  'spawn-animals',
  'spawn-npcs',
  'generate-structures'
])

const INTEGER_RANGES: Record<string, [number, number]> = {
  'server-port': [1, 65535],
  'max-players': [1, 10000],
  'view-distance': [2, 32],
  'simulation-distance': [2, 32],
  'spawn-protection': [0, 10000]
}

const CHOICES: Record<string, string[]> = {
  difficulty: ['peaceful', 'easy', 'normal', 'hard'],
  gamemode: ['survival', 'creative', 'adventure', 'spectator']
}

/** 1つの値の長さの上限 */
const VALUE_MAX = 1000

/** 変更しようとしている値が正しいか確かめる（間違っていれば invalidInput） */
export function validateProperty(key: string, value: string): void {
  const invalid = (): never => {
    throw new SabakanError('invalidInput', key)
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(key)) invalid()
  // 制御文字（改行など）は入れない。日本語などはそのまま使える
  // eslint-disable-next-line no-control-regex
  if (value.length > VALUE_MAX || /[\u0000-\u001f\u007f]/.test(value)) invalid()
  if (BOOLEAN_KEYS.has(key) && value !== 'true' && value !== 'false') invalid()
  const range = INTEGER_RANGES[key]
  if (range) {
    const n = Number(value)
    if (!/^\d+$/.test(value) || n < range[0] || n > range[1]) invalid()
  }
  if (CHOICES[key] && !CHOICES[key].includes(value)) invalid()
}

export async function readPropertiesFile(dir: string): Promise<Map<string, string>> {
  try {
    return parseProperties(await readFile(join(dir, PROPERTIES), 'utf8'))
  } catch {
    return new Map()
  }
}

/** 変えた項目だけを書き換える（ほかの項目と並び順はそのまま） */
export async function updatePropertiesFile(
  dir: string,
  changes: Record<string, string>
): Promise<void> {
  for (const [key, value] of Object.entries(changes)) validateProperty(key, value)
  const props = await readPropertiesFile(dir)
  for (const [key, value] of Object.entries(changes)) props.set(key, value)
  const file = join(dir, PROPERTIES)
  await writeFile(`${file}.tmp`, serializeProperties(props, 'Minecraft server properties'), 'utf8')
  await rename(`${file}.tmp`, file)
}

/** ワールドのフォルダがもうあるか（シード値は新しいワールドにしか効かない） */
export function worldExists(dir: string, props: Map<string, string>): boolean {
  const level = props.get('level-name') || 'world'
  return existsSync(join(dir, level, 'level.dat'))
}

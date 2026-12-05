/**
 * ホワイトリスト / OP / BAN の読み書き。
 * - サーバーが止まっているとき：JSON ファイルを直接書き換える
 * - 動いているとき：コマンドを送る（サーバーが覚えている内容とずれないように）
 */
import { createHash } from 'crypto'
import { readFile, rename, writeFile } from 'fs/promises'
import { join } from 'path'
import {
  formatUuid,
  type BanEntry,
  type ListedPlayer,
  type PlayerListChange,
  type PlayerListKind,
  type PlayerLists,
  type PlayerProfile
} from '../../../shared/servers'
import { readPropertiesFile } from './server-settings'

export const PLAYER_FILES: Record<PlayerListKind, string> = {
  whitelist: 'whitelist.json',
  ops: 'ops.json',
  bannedPlayers: 'banned-players.json',
  bannedIps: 'banned-ips.json'
}

type JsonEntry = Record<string, unknown>

async function readEntries(dir: string, list: PlayerListKind): Promise<JsonEntry[]> {
  try {
    const value: unknown = JSON.parse(await readFile(join(dir, PLAYER_FILES[list]), 'utf8'))
    return Array.isArray(value)
      ? value.filter((v): v is JsonEntry => typeof v === 'object' && v !== null)
      : []
  } catch {
    return []
  }
}

async function writeEntries(
  dir: string,
  list: PlayerListKind,
  entries: JsonEntry[]
): Promise<void> {
  const file = join(dir, PLAYER_FILES[list])
  await writeFile(`${file}.tmp`, JSON.stringify(entries, null, 2), 'utf8')
  await rename(`${file}.tmp`, file)
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

function toPlayer(e: JsonEntry): ListedPlayer | null {
  const name = str(e.name)
  return name ? { name, uuid: str(e.uuid) } : null
}

function toBan(e: JsonEntry): BanEntry {
  return {
    name: str(e.name),
    uuid: str(e.uuid),
    ip: str(e.ip),
    reason: str(e.reason),
    created: str(e.created)
  }
}

export async function readPlayerLists(dir: string): Promise<PlayerLists> {
  const [props, whitelist, ops, bannedPlayers, bannedIps] = await Promise.all([
    readPropertiesFile(dir),
    readEntries(dir, 'whitelist'),
    readEntries(dir, 'ops'),
    readEntries(dir, 'bannedPlayers'),
    readEntries(dir, 'bannedIps')
  ])
  return {
    whitelistEnabled: props.get('white-list') === 'true',
    onlineMode: props.get('online-mode') !== 'false',
    whitelist: whitelist.map(toPlayer).filter((p): p is ListedPlayer => p !== null),
    ops: ops.map(toPlayer).filter((p): p is ListedPlayer => p !== null),
    bannedPlayers: bannedPlayers.map(toBan).filter((b) => b.name),
    bannedIps: bannedIps.map(toBan).filter((b) => b.ip)
  }
}

/** オフラインモード（非正規版も入れる設定）のときに Minecraft が使う UUID */
export function offlineUuid(name: string): string {
  const hash = createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest()
  hash[6] = (hash[6] & 0x0f) | 0x30 // バージョン 3
  hash[8] = (hash[8] & 0x3f) | 0x80
  return formatUuid(hash.toString('hex'))
}

/** BAN の日時の書き方（Minecraft と同じ：2026-12-05 21:00:00 +0900） */
export function formatBanDate(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  const offset = -date.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const abs = Math.abs(offset)
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ` +
    `${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`
  )
}

const sameName = (a: unknown, b: string): boolean =>
  typeof a === 'string' && a.toLowerCase() === b.toLowerCase()

/** すでに同じ状態になっていて、何もしなくていいか */
export function isAlreadyApplied(lists: PlayerLists, change: PlayerListChange): boolean {
  const entries: (ListedPlayer | BanEntry)[] = lists[change.list]
  const present = entries.some((e) =>
    change.list === 'bannedIps'
      ? (e as BanEntry).ip === change.target
      : sameName(e.name, change.target)
  )
  return change.action === 'add' ? present : !present
}

/** 止まっているサーバーのファイルを書き換える（追加のときは profile が必要） */
export async function editPlayerFile(
  dir: string,
  change: PlayerListChange,
  profile: PlayerProfile | null,
  now = new Date()
): Promise<void> {
  const { list, action, target } = change
  const matches = (e: JsonEntry): boolean =>
    list === 'bannedIps'
      ? e.ip === target
      : sameName(e.name, target) || (profile !== null && e.uuid === profile.id)
  const entries = (await readEntries(dir, list)).filter((e) => !matches(e))

  if (action === 'add') {
    const ban = {
      created: formatBanDate(now),
      source: 'Server',
      expires: 'forever',
      reason: change.reason || 'Banned by an operator.'
    }
    if (list === 'bannedIps') {
      entries.push({ ip: target, ...ban })
    } else {
      if (!profile) throw new Error('profile is required')
      const player = { uuid: profile.id, name: profile.name }
      if (list === 'whitelist') entries.push(player)
      else if (list === 'ops') entries.push({ ...player, level: 4, bypassesPlayerLimit: false })
      else entries.push({ ...player, ...ban })
    }
  }
  await writeEntries(dir, list, entries)
}

/** 動いているサーバーに送るコマンド */
export function playerCommand(change: PlayerListChange): string {
  const { list, action, target } = change
  const reason = change.reason ? ` ${change.reason}` : ''
  switch (list) {
    case 'whitelist':
      return `whitelist ${action} ${target}`
    case 'ops':
      return action === 'add' ? `op ${target}` : `deop ${target}`
    case 'bannedPlayers':
      return action === 'add' ? `ban ${target}${reason}` : `pardon ${target}`
    case 'bannedIps':
      return action === 'add' ? `ban-ip ${target}${reason}` : `pardon-ip ${target}`
  }
}

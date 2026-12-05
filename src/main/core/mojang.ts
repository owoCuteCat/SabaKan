import { formatUuid, isValidPlayerName, type PlayerProfile } from '../../shared/servers'
import { SabakanError } from './errors'
import { httpGet } from './http'

/** Minecraft の ID から UUID を調べる。見つからなければ null */
export async function lookupProfile(name: string): Promise<PlayerProfile | null> {
  if (!isValidPlayerName(name)) throw new SabakanError('invalidInput', `invalid player name`)
  const res = await httpGet(
    `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`,
    10_000
  )
  if (res.status === 404 || res.status === 204) return null
  if (!res.ok) throw new SabakanError('network', `Mojang profile lookup: HTTP ${res.status}`)
  const body = (await res.json()) as { id: string; name: string }
  return { id: formatUuid(body.id), name: body.name }
}

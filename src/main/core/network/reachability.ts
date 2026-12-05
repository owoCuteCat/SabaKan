/**
 * 外（インターネット）からサーバーにつながるかを、公開 API（mcstatus.io）で確かめる。
 * ボタンを押したときだけ1回問い合わせる（mcstatus.io の制限は1つの IP から毎秒5回まで）。
 */
import { SabakanError } from '../errors'
import { fetchJson } from '../http'

const API = 'https://api.mcstatus.io/v2/status/java'

/** host、または host:port の形か（IPv4 も可） */
export function isCheckableAddress(address: string): boolean {
  const m = /^([A-Za-z0-9.-]{1,253})(?::(\d{1,5}))?$/.exec(address)
  if (!m || m[1].startsWith('.') || m[1].endsWith('.') || !m[1].includes('.')) return false
  return m[2] === undefined || (Number(m[2]) >= 1 && Number(m[2]) <= 65535)
}

export async function checkReachable(address: string): Promise<boolean> {
  if (!isCheckableAddress(address)) throw new SabakanError('invalidInput', 'address')
  const status = await fetchJson<{ online?: boolean }>(`${API}/${encodeURIComponent(address)}`)
  return status.online === true
}

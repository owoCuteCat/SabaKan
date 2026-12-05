/**
 * UPnP（IGD）でルーターにポート開放を頼む。
 * SSDP でルーターを探し、SOAP で AddPortMapping / DeletePortMapping / GetExternalIPAddress を送る。
 * ルーターとの通信は家の中（プライベート IP）だけに限る。
 */
import { createSocket, type Socket } from 'dgram'
import { isNonGlobalIpv4 } from '../../../shared/connection'

const SSDP_ADDRESS = '239.255.255.250'
const SSDP_PORT = 1900
const SEARCH_TARGETS = [
  'urn:schemas-upnp-org:device:InternetGatewayDevice:1',
  'urn:schemas-upnp-org:device:InternetGatewayDevice:2',
  'urn:schemas-upnp-org:service:WANIPConnection:1',
  'urn:schemas-upnp-org:service:WANPPPConnection:1'
]
/** 使えるサービス（上ほど優先） */
const SERVICE_TYPES = [
  'urn:schemas-upnp-org:service:WANIPConnection:2',
  'urn:schemas-upnp-org:service:WANIPConnection:1',
  'urn:schemas-upnp-org:service:WANPPPConnection:1'
]
const HTTP_TIMEOUT_MS = 5000

export interface Gateway {
  controlUrl: string
  serviceType: string
  /** ルーターと話せる、この PC の LAN の IP アドレス */
  localAddress: string
}

export class UpnpError extends Error {
  constructor(
    readonly code: number | undefined,
    message: string
  ) {
    super(message)
  }
}

/** URL が家の中（プライベート IPv4）の http か */
export function isLanHttpUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return (
      u.protocol === 'http:' &&
      /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname) &&
      isNonGlobalIpv4(u.hostname)
    )
  } catch {
    return false
  }
}

/** SSDP の返事から LOCATION を取り出す */
export function parseSsdpLocation(message: string): string | undefined {
  return /^location:\s*(\S+)\s*$/im.exec(message)?.[1]
}

/** ルーターの説明 XML から、ポート開放に使うサービスを探す */
export function parseDescription(
  xml: string,
  location: string
): { controlUrl: string; serviceType: string } | null {
  const base = /<URLBase>\s*([^<\s]+)\s*<\/URLBase>/i.exec(xml)?.[1] || location
  const services = [...xml.matchAll(/<service>([\s\S]*?)<\/service>/gi)].map((m) => ({
    serviceType: /<serviceType>\s*([^<\s]+)\s*<\/serviceType>/i.exec(m[1])?.[1],
    controlURL: /<controlURL>\s*([^<\s]+)\s*<\/controlURL>/i.exec(m[1])?.[1]
  }))
  for (const type of SERVICE_TYPES) {
    const found = services.find((s) => s.serviceType === type && s.controlURL)
    if (!found) continue
    try {
      const controlUrl = new URL(found.controlURL!, base).toString()
      if (isLanHttpUrl(controlUrl)) return { controlUrl, serviceType: type }
    } catch {
      // おかしな URL は使わない
    }
  }
  return null
}

const escapeXml = (text: string): string => text.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)

async function lanFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!isLanHttpUrl(url)) throw new UpnpError(undefined, `not a LAN url: ${url}`)
  return fetch(url, { ...init, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) })
}

/** LAN の中でルーターを探す（見つからなければ null） */
export async function discoverGateway(
  localAddresses: string[],
  timeoutMs = 2500
): Promise<Gateway | null> {
  const locations = new Map<string, string>()
  const sockets: Socket[] = []
  await Promise.all(
    localAddresses.map(
      (address) =>
        new Promise<void>((resolve) => {
          const socket = createSocket({ type: 'udp4', reuseAddr: true })
          sockets.push(socket)
          socket.on('error', () => resolve())
          socket.on('message', (msg) => {
            const location = parseSsdpLocation(msg.toString('utf8'))
            if (location && isLanHttpUrl(location) && !locations.has(location)) {
              locations.set(location, address)
            }
          })
          socket.bind({ address, port: 0 }, () => {
            for (const st of SEARCH_TARGETS) {
              const message = Buffer.from(
                'M-SEARCH * HTTP/1.1\r\n' +
                  `HOST: ${SSDP_ADDRESS}:${SSDP_PORT}\r\n` +
                  'MAN: "ssdp:discover"\r\n' +
                  'MX: 2\r\n' +
                  `ST: ${st}\r\n\r\n`
              )
              socket.send(message, SSDP_PORT, SSDP_ADDRESS)
            }
            resolve()
          })
        })
    )
  )
  await new Promise((r) => setTimeout(r, timeoutMs))
  for (const socket of sockets) {
    try {
      socket.close()
    } catch {
      // すでに閉じている
    }
  }

  for (const [location, localAddress] of locations) {
    try {
      const res = await lanFetch(location)
      if (!res.ok) continue
      const service = parseDescription(await res.text(), location)
      if (service) return { ...service, localAddress }
    } catch {
      // 次の候補へ
    }
  }
  return null
}

async function soap(
  gateway: Gateway,
  action: string,
  args: Record<string, string | number>
): Promise<string> {
  const body =
    '<?xml version="1.0"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    `<s:Body><u:${action} xmlns:u="${gateway.serviceType}">` +
    Object.entries(args)
      .map(([k, v]) => `<${k}>${escapeXml(String(v))}</${k}>`)
      .join('') +
    `</u:${action}></s:Body></s:Envelope>`
  let res: Response
  try {
    res = await lanFetch(gateway.controlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPAction: `"${gateway.serviceType}#${action}"`
      },
      body
    })
  } catch (error) {
    throw new UpnpError(undefined, `${action}: ${(error as Error).message}`)
  }
  const text = await res.text()
  if (!res.ok) {
    const code = Number(/<errorCode>\s*(\d+)\s*<\/errorCode>/i.exec(text)?.[1]) || undefined
    const description = /<errorDescription>\s*([^<]*)<\/errorDescription>/i.exec(text)?.[1]
    throw new UpnpError(code, `${action}: ${code ?? res.status} ${description ?? ''}`.trim())
  }
  return text
}

/** ポートを開ける。成功したら、更新が必要な時間（秒、0 は無期限）を返す */
export async function addPortMapping(
  gateway: Gateway,
  port: number,
  description: string
): Promise<number> {
  const args = (lease: number): Record<string, string | number> => ({
    NewRemoteHost: '',
    NewExternalPort: port,
    NewProtocol: 'TCP',
    NewInternalPort: port,
    NewInternalClient: gateway.localAddress,
    NewEnabled: 1,
    NewPortMappingDescription: description,
    NewLeaseDuration: lease
  })
  try {
    await soap(gateway, 'AddPortMapping', args(0))
    return 0
  } catch (error) {
    // 無期限を受け付けないルーター（IGD v2 など）には、期限付きで頼む
    await soap(gateway, 'AddPortMapping', args(3600)).catch(() => {
      throw error
    })
    return 3600
  }
}

export async function deletePortMapping(gateway: Gateway, port: number): Promise<void> {
  await soap(gateway, 'DeletePortMapping', {
    NewRemoteHost: '',
    NewExternalPort: port,
    NewProtocol: 'TCP'
  })
}

export async function getExternalIp(gateway: Gateway): Promise<string | undefined> {
  const text = await soap(gateway, 'GetExternalIPAddress', {})
  return (
    /<NewExternalIPAddress>\s*([^<\s]*)\s*<\/NewExternalIPAddress>/i.exec(text)?.[1] || undefined
  )
}

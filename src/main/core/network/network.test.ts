import { describe, expect, it, vi } from 'vitest'
import { isNonGlobalIpv4, isValidShareAddress } from '../../../shared/connection'
import { ConnectionManager, type UpnpApi } from './connection'
import { isCheckableAddress } from './reachability'
import { isLanHttpUrl, parseDescription, parseSsdpLocation, UpnpError } from './upnp'

const DESCRIPTION = `<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
 <device>
  <serviceList>
   <service>
    <serviceType>urn:schemas-upnp-org:service:Layer3Forwarding:1</serviceType>
    <controlURL>/l3f</controlURL>
   </service>
   <service>
    <serviceType>urn:schemas-upnp-org:service:WANPPPConnection:1</serviceType>
    <controlURL>/ppp</controlURL>
   </service>
   <service>
    <serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType>
    <controlURL>/upnp/control/WANIPConn1</controlURL>
   </service>
  </serviceList>
 </device>
</root>`

describe('upnp', () => {
  it('SSDP の返事から LOCATION を読む', () => {
    expect(
      parseSsdpLocation(
        'HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=120\r\nLocation: http://192.168.1.1:5000/rootDesc.xml\r\n\r\n'
      )
    ).toBe('http://192.168.1.1:5000/rootDesc.xml')
  })

  it('説明 XML から、ポート開放に使うサービスを選ぶ（WANIPConnection を優先）', () => {
    expect(parseDescription(DESCRIPTION, 'http://192.168.1.1:5000/rootDesc.xml')).toEqual({
      controlUrl: 'http://192.168.1.1:5000/upnp/control/WANIPConn1',
      serviceType: 'urn:schemas-upnp-org:service:WANIPConnection:1'
    })
  })

  it('家の外を指す URL には送らない', () => {
    expect(isLanHttpUrl('http://192.168.1.1:5000/x')).toBe(true)
    expect(isLanHttpUrl('http://8.8.8.8/x')).toBe(false)
    expect(isLanHttpUrl('https://192.168.1.1/x')).toBe(false)
    expect(isLanHttpUrl('http://router.example.com/x')).toBe(false)
    expect(
      parseDescription(
        DESCRIPTION.replace('/upnp/control/WANIPConn1', 'http://8.8.8.8/c'),
        'http://192.168.1.1/d'
      )
    ).toEqual({
      controlUrl: 'http://192.168.1.1/ppp',
      serviceType: 'urn:schemas-upnp-org:service:WANPPPConnection:1'
    })
  })
})

describe('アドレスの判定', () => {
  it('グローバル IP ではないもの（v6プラス・CGNAT など）', () => {
    expect(isNonGlobalIpv4('192.168.0.10')).toBe(true)
    expect(isNonGlobalIpv4('10.1.2.3')).toBe(true)
    expect(isNonGlobalIpv4('100.64.0.1')).toBe(true)
    expect(isNonGlobalIpv4('172.20.0.1')).toBe(true)
    expect(isNonGlobalIpv4('203.0.113.5')).toBe(false)
    expect(isNonGlobalIpv4('8.8.8.8')).toBe(false)
  })

  it('playit.gg のアドレスとして登録できる形', () => {
    expect(isValidShareAddress('cool-server.joinmc.link')).toBe(true)
    expect(isValidShareAddress('abc.gl.joinmc.link:12345')).toBe(true)
    expect(isValidShareAddress('localhost')).toBe(false)
    expect(isValidShareAddress('a.b:99999')).toBe(false)
    expect(isValidShareAddress('https://x.joinmc.link')).toBe(false)
    expect(isCheckableAddress('203.0.113.5:25565')).toBe(true)
    expect(isCheckableAddress('a b')).toBe(false)
  })
})

function fakeUpnp(overrides: Partial<UpnpApi> = {}): UpnpApi {
  return {
    discoverGateway: vi.fn(async () => ({
      controlUrl: 'http://192.168.1.1/c',
      serviceType: 'urn:schemas-upnp-org:service:WANIPConnection:1',
      localAddress: '192.168.1.10'
    })),
    addPortMapping: vi.fn(async () => 0),
    deletePortMapping: vi.fn(async () => undefined),
    getExternalIp: vi.fn(async () => '203.0.113.5'),
    ...overrides
  }
}

describe('ConnectionManager', () => {
  const lan = (): string[] => ['192.168.1.10']

  it('UPnP：開けて、グローバル IP のアドレスを出し、止めたら閉じる', async () => {
    const upnp = fakeUpnp()
    const m = new ConnectionManager(
      upnp,
      lan,
      async () => false,
      async () => true
    )
    await m.open('a', { method: 'upnp', port: 25566 })
    expect(m.status('a', 'upnp')).toEqual({
      method: 'upnp',
      phase: 'ready',
      address: '203.0.113.5:25566'
    })
    expect(await m.checkReach('a')).toBe('ok')
    await m.close('a')
    expect(upnp.deletePortMapping).toHaveBeenCalledTimes(1)
    expect(m.status('a', 'upnp').phase).toBe('idle')
  })

  it('UPnP：ルーターの外側がプライベート IP なら、閉じて notGlobal', async () => {
    const upnp = fakeUpnp({ getExternalIp: vi.fn(async () => '100.64.1.2') })
    const m = new ConnectionManager(upnp, lan)
    await m.open('a', { method: 'upnp', port: 25565 })
    expect(m.status('a', 'upnp')).toMatchObject({ phase: 'failed', error: 'notGlobal' })
    expect(upnp.deletePortMapping).toHaveBeenCalledTimes(1)
  })

  it('UPnP：ルーターが見つからない・断られた', async () => {
    const none = new ConnectionManager(fakeUpnp({ discoverGateway: vi.fn(async () => null) }), lan)
    await none.open('a', { method: 'upnp', port: 25565 })
    expect(none.status('a', 'upnp')).toMatchObject({ phase: 'failed', error: 'noRouter' })

    const refused = new ConnectionManager(
      fakeUpnp({
        addPortMapping: vi.fn(async () => {
          throw new UpnpError(718, 'ConflictInMappingEntry')
        })
      }),
      lan
    )
    await refused.open('a', { method: 'upnp', port: 25565 })
    expect(refused.status('a', 'upnp')).toMatchObject({
      phase: 'failed',
      error: 'mappingFailed',
      detail: '718'
    })
  })

  it('playit.gg：アドレスが登録されていれば ready、なければ needsSetup', async () => {
    const m = new ConnectionManager(fakeUpnp(), lan, async () => true)
    await m.open('a', { method: 'playit', port: 25565, playitAddress: 'x.joinmc.link' })
    expect(m.status('a', 'playit')).toEqual({
      method: 'playit',
      phase: 'ready',
      address: 'x.joinmc.link',
      playitRunning: true
    })
    await m.open('b', { method: 'playit', port: 25565 })
    expect(m.status('b', 'playit').phase).toBe('needsSetup')
  })
})

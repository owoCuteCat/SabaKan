/**
 * サーバーごとの「家の外の友達とつなぐ」状態を管理する。
 * - UPnP：サーバーを起動したらポートを開け、止めたら閉じる
 * - playit.gg：登録されたアドレスを表示する（公式アプリが動いているかも見る）
 */
import { EventEmitter } from 'events'
import {
  isNonGlobalIpv4,
  type ConnectionStatus,
  type ReachState,
  type ShareMethod
} from '../../../shared/connection'
import { formatAddress } from '../../../shared/servers'
import { getLanAddresses } from './lan'
import { isPlayitRunning } from './playit'
import { checkReachable } from './reachability'
import {
  addPortMapping,
  deletePortMapping,
  discoverGateway,
  getExternalIp,
  UpnpError,
  type Gateway
} from './upnp'

export interface ShareTarget {
  method: ShareMethod
  port: number
  playitAddress?: string
}

interface Session {
  target: ShareTarget
  status: ConnectionStatus
  gateway?: Gateway
  renewTimer?: NodeJS.Timeout
  /** 起動・停止が重なったときに、古い処理の結果を捨てるため */
  generation: number
}

export interface UpnpApi {
  discoverGateway: typeof discoverGateway
  addPortMapping: typeof addPortMapping
  deletePortMapping: typeof deletePortMapping
  getExternalIp: typeof getExternalIp
}

const DEFAULT_UPNP: UpnpApi = { discoverGateway, addPortMapping, deletePortMapping, getExternalIp }

export class ConnectionManager extends EventEmitter<{ changed: [string] }> {
  private readonly sessions = new Map<string, Session>()

  constructor(
    private readonly upnp: UpnpApi = DEFAULT_UPNP,
    private readonly lanAddresses: () => string[] = getLanAddresses,
    private readonly playitRunning: () => Promise<boolean> = isPlayitRunning,
    private readonly reachable: (address: string) => Promise<boolean> = checkReachable
  ) {
    super()
  }

  /** 止まっているサーバーの状態 */
  static idle(method: ShareMethod): ConnectionStatus {
    return { method, phase: 'idle' }
  }

  status(id: string, method: ShareMethod): ConnectionStatus {
    return this.sessions.get(id)?.status ?? ConnectionManager.idle(method)
  }

  private set(id: string, session: Session, status: ConnectionStatus): void {
    session.status = status
    this.emit('changed', id)
  }

  /** サーバーが起動したとき・つなぎ方を変えたとき */
  async open(id: string, target: ShareTarget): Promise<void> {
    await this.close(id)
    const session: Session = {
      target,
      status: { method: target.method, phase: 'working' },
      generation: Date.now()
    }
    this.sessions.set(id, session)
    const { generation } = session
    const current = (): boolean => this.sessions.get(id)?.generation === generation

    if (target.method === 'off') {
      this.set(id, session, { method: 'off', phase: 'ready' })
      return
    }
    if (target.method === 'playit') {
      const running = await this.playitRunning()
      if (!current()) return
      this.set(
        id,
        session,
        target.playitAddress
          ? {
              method: 'playit',
              phase: 'ready',
              address: target.playitAddress,
              playitRunning: running
            }
          : { method: 'playit', phase: 'needsSetup', playitRunning: running }
      )
      return
    }

    this.emit('changed', id)
    const gateway = await this.upnp.discoverGateway(this.lanAddresses()).catch(() => null)
    if (!current()) return
    if (!gateway) {
      this.set(id, session, { method: 'upnp', phase: 'failed', error: 'noRouter' })
      return
    }
    let lease: number
    try {
      lease = await this.upnp.addPortMapping(gateway, target.port, `SabaKan ${target.port}`)
    } catch (error) {
      if (!current()) return
      const detail =
        error instanceof UpnpError && error.code ? String(error.code) : (error as Error).message
      this.set(id, session, { method: 'upnp', phase: 'failed', error: 'mappingFailed', detail })
      return
    }
    session.gateway = gateway
    if (!current()) {
      await this.upnp.deletePortMapping(gateway, target.port).catch(() => undefined)
      return
    }
    const ip = await this.upnp.getExternalIp(gateway).catch(() => undefined)
    if (!current()) return
    if (!ip || isNonGlobalIpv4(ip)) {
      // v6プラス・CGNAT・二重ルーターなど。開けても外からは届かないので閉じておく
      await this.upnp.deletePortMapping(gateway, target.port).catch(() => undefined)
      session.gateway = undefined
      this.set(id, session, { method: 'upnp', phase: 'failed', error: 'notGlobal', detail: ip })
      return
    }
    if (lease > 0) {
      // 期限付きのルーターには、切れる前に頼み直す
      session.renewTimer = setInterval(
        () => {
          void this.upnp
            .addPortMapping(gateway, target.port, `SabaKan ${target.port}`)
            .catch(() => undefined)
        },
        (lease * 1000) / 2
      )
    }
    this.set(id, session, {
      method: 'upnp',
      phase: 'ready',
      address: formatAddress(ip, target.port)
    })
  }

  /** サーバーが止まったとき：開けたポートを閉じる */
  async close(id: string): Promise<void> {
    const session = this.sessions.get(id)
    if (!session) return
    this.sessions.delete(id)
    clearInterval(session.renewTimer)
    if (session.gateway) {
      await this.upnp.deletePortMapping(session.gateway, session.target.port).catch(() => undefined)
    }
    this.emit('changed', id)
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.sessions.keys()].map((id) => this.close(id)))
  }

  /** 外からつながるかを確かめる（ボタンを押したときだけ） */
  async checkReach(id: string): Promise<ReachState> {
    const session = this.sessions.get(id)
    const address = session?.status.address
    if (!session || !address) return 'error'
    const setReach = (reach: ReachState): void =>
      this.set(id, session, { ...session.status, reach })
    setReach('checking')
    let reach: ReachState
    try {
      reach = (await this.reachable(address)) ? 'ok' : 'unreachable'
    } catch {
      reach = 'error'
    }
    if (this.sessions.get(id) === session) setReach(reach)
    return reach
  }

  /** playit.gg の公式アプリが動いているかを見直す */
  async refreshPlayit(id: string): Promise<void> {
    const session = this.sessions.get(id)
    if (!session || session.target.method !== 'playit') return
    const running = await this.playitRunning()
    if (this.sessions.get(id) === session) {
      this.set(id, session, { ...session.status, playitRunning: running })
    }
  }
}

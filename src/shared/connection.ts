/**
 * 家の外の友達とつなぐ（UPnP / playit.gg）の型
 */

/**
 * - off: 同じ Wi-Fi・LAN の友達だけ
 * - upnp: ルーターのポートを自動で開ける
 * - playit: playit.gg の無料トンネルを使う
 *   （playit.gg の利用規約に合わせ、SabaKan はプログラムを配ったり自動で操作したりしない。
 *   公式アプリで作ったアドレスを登録してもらい、表示と到達確認だけをする）
 */
export type ShareMethod = 'off' | 'upnp' | 'playit'
export const SHARE_METHODS: readonly ShareMethod[] = ['off', 'upnp', 'playit']

/**
 * - idle: サーバーが止まっている
 * - working: 準備中
 * - ready: 友達に教えるアドレスがある
 * - needsSetup: playit.gg のアドレスがまだ登録されていない
 * - failed: うまくいかなかった（error を見る）
 */
export type ConnectionPhase = 'idle' | 'working' | 'ready' | 'needsSetup' | 'failed'

/**
 * - noRouter: UPnP に対応したルーターが見つからない
 * - mappingFailed: ルーターがポートを開けてくれなかった
 * - notGlobal: ルーターの外側がグローバル IP ではない（v6プラス・CGNAT など）
 */
export type ConnectionError = 'noRouter' | 'mappingFailed' | 'notGlobal'

/** 外から本当につながるかの確認結果 */
export type ReachState = 'checking' | 'ok' | 'unreachable' | 'error'

export interface ConnectionStatus {
  method: ShareMethod
  phase: ConnectionPhase
  /** 友達に教えるアドレス */
  address?: string
  error?: ConnectionError
  detail?: string
  reach?: ReachState
  /** playit.gg のプログラムが動いているか（playit のときだけ） */
  playitRunning?: boolean
}

/** playit.gg などのアドレスとして使える形か（ホスト名、または ホスト名:ポート） */
export function isValidShareAddress(text: string): boolean {
  const m =
    /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?)+)(?::(\d{1,5}))?$/.exec(
      text
    )
  if (!m) return false
  return m[2] === undefined || (Number(m[2]) >= 1 && Number(m[2]) <= 65535)
}

/** プライベート IP / CGNAT など、インターネットから直接届かないアドレスか */
export function isNonGlobalIpv4(ip: string): boolean {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip)
  if (!m) return true
  const [a, b] = [Number(m[1]), Number(m[2])]
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  )
}

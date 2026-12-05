import { useEffect, useState } from 'react'

/** active の間、1秒ごとに今の時刻を返す（稼働時間の表示用） */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

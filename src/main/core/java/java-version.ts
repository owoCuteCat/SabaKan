/**
 * Minecraft が求める Java のバージョンを、実際に入れるバージョンに変える。
 * - 指定なし（古いバージョン）→ 8
 * - 16（1.17）→ 17 で動くので、長期サポート版の 17 にまとめる
 */
export function normalizeJavaMajor(requested: number | undefined): number {
  if (!requested || requested <= 8) return 8
  if (requested <= 17) return 17
  return requested
}

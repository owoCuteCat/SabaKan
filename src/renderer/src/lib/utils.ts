import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Tailwind のクラスをきれいにまとめる（shadcn/ui の定番ヘルパー） */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

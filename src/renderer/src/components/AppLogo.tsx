/** SabaKan のロゴ（resources/icon.svg と同じ絵） */
export function AppLogo({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg viewBox="0 0 512 512" className={className} aria-hidden="true">
      <rect width="512" height="512" rx="112" fill="#1F74C4" />
      <path d="M140 256 L76 196 Q94 256 76 316 Z" fill="#FFFFFF" />
      <path d="M116 256 C172 170 340 152 436 256 C340 360 172 342 116 256 Z" fill="#FFFFFF" />
      <path
        d="M200 222 q17.5 -16 35 0 t35 0 t35 0 t35 0"
        fill="none"
        stroke="#1F74C4"
        strokeWidth="12"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="384" cy="244" r="13" fill="#1F74C4" />
    </svg>
  )
}

/**
 * The coat's technical flat, with the sleeve and hem lines in chalk, from the Account board's
 * "Fittings and repairs". Decorative: the text beside it says what it shows.
 */
export function CoatFlat({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 340 440"
      width="200"
      height="259"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M146 34 C152 40 188 40 194 34 L232 52 C248 58 256 70 260 92 L284 262 L254 268 L238 140 L240 404 L100 404 L102 140 L86 268 L56 262 L80 92 C84 70 92 58 108 52 Z" />
      <path d="M146 34 L136 46 L128 74 L142 78 L166 132 L170 404" />
      <path d="M194 34 L204 46 L212 74 L198 78 L172 132" />
      <path d="M136 46 L150 70 L142 78" />
      <path d="M204 46 L190 70 L198 78" />
      <path d="M112 262 L150 262 L152 312 L114 312 Z" />
      <path d="M188 262 L226 262 L228 312 L190 312 Z" />
      <path d="M102 140 C104 120 100 100 108 52" />
      <path d="M238 140 C236 120 240 100 232 52" />
      <g stroke="var(--thread)" strokeDasharray="4 4">
        <path d="M56 246 L90 253" />
        <path d="M284 246 L250 253" />
        <path d="M96 386 L244 386" />
      </g>
    </svg>
  )
}

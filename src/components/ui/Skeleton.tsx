/** Grey placeholder blocks while something loads. The pulse stops for people who ask for reduced motion. */
export function Skeleton({ lines = 3, label = 'Loading' }: { lines?: number; label?: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-3">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="h-16 rounded-2xl bg-muted motion-safe:animate-pulse" />
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  )
}

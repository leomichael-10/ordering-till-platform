import type { ReactNode } from 'react'
import { badgeClass, type BadgeTone } from './styles'

/** Status in words and colour, never colour alone. */
export function Badge({ tone, children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={badgeClass(tone)}>{children}</span>
}

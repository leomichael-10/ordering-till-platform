// Class recipes for the shared design kit (F1). Plain Tailwind, no UI library. Every tap target
// is at least 48px (min-h-12) and every input uses 16px text (text-base) so phones never zoom.

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'
export type ButtonSize = 'md' | 'lg'

const BUTTON_BASE =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl font-semibold transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50'

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-fg hover:brightness-110',
  secondary: 'border border-line bg-surface text-ink hover:bg-muted',
  danger: 'bg-red-700 text-white hover:bg-red-800',
  ghost: 'text-ink hover:bg-muted',
}

const BUTTON_SIZE: Record<ButtonSize, string> = {
  md: 'px-4 text-base',
  lg: 'w-full px-5 text-lg',
}

export function buttonClass({ variant = 'primary', size = 'md' }: { variant?: ButtonVariant; size?: ButtonSize } = {}): string {
  return `${BUTTON_BASE} ${BUTTON_VARIANT[variant]} ${BUTTON_SIZE[size]}`
}

export function inputClass(): string {
  return 'block min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-base text-ink placeholder:text-ink-soft'
}

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

const BADGE_TONE: Record<BadgeTone, string> = {
  neutral: 'bg-muted text-ink',
  info: 'bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100',
  success: 'bg-green-100 text-green-900 dark:bg-green-900 dark:text-green-100',
  warning: 'bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100',
  danger: 'bg-red-100 text-red-900 dark:bg-red-900 dark:text-red-100',
}

export function badgeClass(tone: BadgeTone = 'neutral'): string {
  return `inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-semibold ${BADGE_TONE[tone]}`
}

export const cardClass = 'rounded-2xl border border-line bg-surface p-4 shadow-sm'

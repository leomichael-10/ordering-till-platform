import type { Metadata } from 'next'
import type { StaffRole } from './session'
import { homePathFor } from './roles'

/** Each business installs as its own app: its own name, icon, start page and window. */

export const APP_ICON_SIZES = [180, 192, 512] as const

/** Used when a business has not picked an accent colour, so two apps never look the same by default. */
const ICON_COLORS = ['#b45309', '#0f766e', '#be123c', '#1d4ed8', '#7e22ce', '#15803d', '#a21caf', '#334155']

export function appIconColor(slug: string, accentColor: string | null): string {
  if (accentColor) return accentColor
  let hash = 0
  for (const char of slug) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return ICON_COLORS[hash % ICON_COLORS.length]
}

export function businessManifest(account: { name: string; slug: string; accentColor: string | null }) {
  const base = `/${account.slug}`
  return {
    id: `${base}/open`,
    name: account.name,
    short_name: account.name,
    description: `${account.name}: orders and till`,
    start_url: `${base}/open`,
    scope: `${base}/`,
    display: 'standalone',
    background_color: '#0a0a0a',
    theme_color: appIconColor(account.slug, account.accentColor),
    icons: [192, 512].flatMap((size) =>
      (['any', 'maskable'] as const).map((purpose) => ({
        src: `${base}/app-icon/${size}`, sizes: `${size}x${size}`, type: 'image/png', purpose,
      }))
    ),
    shortcuts: [
      { name: 'Till', url: `${base}/till` },
      { name: 'Kitchen', url: `${base}/till/kitchen` },
      { name: 'Waiter', url: `${base}/waiter` },
    ],
  }
}

/** Metadata for a business's staff screens, so installing from any of them installs that business. */
export async function businessAppMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  return {
    manifest: `/${slug}/app-manifest`,
    icons: { icon: `/${slug}/app-icon/192`, apple: `/${slug}/app-icon/180` },
    appleWebApp: { capable: true, statusBarStyle: 'black' },
  }
}

export const lastScreenKey = (slug: string) => `app-last-screen:${slug}`

/** Screens the app may reopen on. Anything else opens the role's home. */
export function rememberedScreen(slug: string, path: string | null): string | null {
  return path !== null && ['till', 'till/kitchen', 'waiter'].some((screen) => path === `/${slug}/${screen}`) ? path : null
}

/** Where the app opens: the screen this device was last on if the role may use it, else its home. */
export function openPathFor(slug: string, role: StaffRole, lastPath: string | null): string {
  const last = rememberedScreen(slug, lastPath)
  if (last) {
    const isWaiterScreen = last === `/${slug}/waiter`
    if (role === 'OWNER' || (role === 'WAITER') === isWaiterScreen) return last
  }
  return homePathFor(slug, role)
}

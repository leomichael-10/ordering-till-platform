'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { lastScreenKey, rememberedScreen } from '../../lib/businessApp'

/** Remembers the staff screen this device is on, so the installed app reopens there. */
export function RememberScreen() {
  const pathname = usePathname()
  useEffect(() => {
    const slug = pathname.split('/')[1]
    if (!rememberedScreen(slug, pathname)) return
    try {
      window.localStorage.setItem(lastScreenKey(slug), pathname)
    } catch {
      // Storage is blocked: the app opens the role's home instead.
    }
  }, [pathname])
  return null
}

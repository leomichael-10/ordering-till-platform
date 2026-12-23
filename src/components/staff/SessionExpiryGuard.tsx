'use client'

import { useEffect } from 'react'
import { installUnauthorizedRedirect } from '../../lib/sessionExpiry'

/** C12: on a staff screen, any 401 from our API leads to this business's sign-in page. */
export function SessionExpiryGuard({ slug }: { slug: string }) {
  useEffect(() => installUnauthorizedRedirect(slug), [slug])
  return null
}

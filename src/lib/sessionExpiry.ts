/**
 * C12: every 401 from our API on a staff screen leads to sign-in. Orders and till actions are
 * already saved on the device before they are sent, so nothing is lost: they send after sign-in.
 */

export function isSessionExpired(status: number, url: string, origin: string): boolean {
  if (status !== 401) return false
  let parsed: URL
  try {
    parsed = new URL(url, origin)
  } catch {
    return false
  }
  if (parsed.origin !== new URL(origin).origin || !parsed.pathname.startsWith('/api/')) return false
  return !/^\/api\/b\/[^/]+\/session$/.test(parsed.pathname) // a wrong password is not an expired session
}

/** A `next` path is only followed back into the same business. */
export function safeNextPath(slug: string, next: string | null | undefined): string | null {
  if (!next || !next.startsWith(`/${slug}/`) || next.startsWith('//')) return null
  return next
}

export function signInPath(slug: string, currentPath: string): string {
  return `/${slug}/staff?next=${encodeURIComponent(currentPath)}`
}

type Target = {
  fetch: typeof fetch
  location: { origin: string; pathname: string; assign: (url: string) => void }
}

/** Wraps fetch so the first 401 of an expired session goes to sign-in. Returns an undo function. */
export function installUnauthorizedRedirect(slug: string, target: Target = window as unknown as Target): () => void {
  const original = target.fetch
  let redirected = false
  target.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await original(input, init)
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!redirected && isSessionExpired(response.status, url, target.location.origin)) {
      redirected = true
      target.location.assign(signInPath(slug, target.location.pathname))
    }
    return response
  }) as typeof fetch
  return () => {
    target.fetch = original
  }
}

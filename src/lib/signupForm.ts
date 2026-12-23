import { slugify } from './slugify'

export const MIN_PASSWORD_LENGTH = 8

/** "https://host:port/" -> "host:port/", shown before the link field instead of a made-up domain. */
export function siteAddressPrefix(origin: string): string {
  return `${origin.replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '')}/`
}

export function signupErrorMessage(status: number, body: { error?: string } | null): string {
  if (status === 409) return 'That link is taken. Choose another one.'
  if (status === 401) return 'Invalid invite code.'
  if (status === 429) return 'Too many attempts. Please wait a bit and try again.'
  return body?.error ?? 'Could not create your account.'
}

export function passwordProblem(password: string): string | null {
  return password.length < MIN_PASSWORD_LENGTH ? `Use at least ${MIN_PASSWORD_LENGTH} characters.` : null
}

/** A name with no English letters or digits gives no link, so the owner must type one. */
export function needsEnglishLink(name: string, slug: string): boolean {
  return name.trim() !== '' && slugify(name) === '' && slug === ''
}

export type SlugState = { slug: string; touched: boolean }

/** The link follows the name until the owner edits it; clearing the name clears the link. */
export function nextSlugState(name: string, current: SlugState): SlugState {
  if (name.trim() === '') return { slug: '', touched: false }
  if (current.touched) return current
  return { slug: slugify(name), touched: false }
}

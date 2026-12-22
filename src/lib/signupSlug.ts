export const RESERVED_SLUGS = ['api', 'signup', 'o', 'admin', 'till', 'staff', '_next']
export const SLUG_PATTERN = /^[a-z0-9-]+$/

export function isValidSlugFormat(slug: string): boolean {
  return SLUG_PATTERN.test(slug) && !RESERVED_SLUGS.includes(slug)
}

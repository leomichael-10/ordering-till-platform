/**
 * Best-effort slug from a business name, for auto-filling the signup slug field.
 * Only a-z0-9- survive (matching the signup route's SLUG_PATTERN); a name with no such
 * characters (e.g. written only in Arabic) comes back as '', so the caller can tell that
 * nothing usable was generated and leave the field for the owner to fill in by hand.
 */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

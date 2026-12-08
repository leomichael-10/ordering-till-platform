export function defaultCodePrefix(slug: string): string {
  const letters = slug.replace(/[^a-zA-Z]/g, '').toUpperCase()
  return (letters + 'XX').slice(0, 2)
}

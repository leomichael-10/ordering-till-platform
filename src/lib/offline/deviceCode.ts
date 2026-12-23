// A short order code generated on the device itself, so a counter order can print a ticket
// before the server has ever seen it (B8). The alphabet matches the server's own code
// generator (src/lib/orderIdentity.ts) — duplicated, not imported, since that module pulls in
// Node's crypto and this one has to run in the browser.
const CODE_ALPHABET = '0123456789BCDFGHJKMNPQRSTVWXYZ'

export function generateDeviceCode(length = 4): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')
}

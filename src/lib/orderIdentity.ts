import { randomBytes, randomInt } from 'crypto'

export const CODE_ALPHABET = '0123456789BCDFGHJKMNPQRSTVWXYZ'

export function generateOrderToken(): string {
  return randomBytes(16).toString('base64url')
}

export function generateCodeSuffix(length = 4): string {
  let suffix = ''
  for (let i = 0; i < length; i++) {
    suffix += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)]
  }
  return suffix
}

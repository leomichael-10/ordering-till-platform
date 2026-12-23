import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(name) ? [full] : []
  })
}

describe('old days are never deleted (D3)', () => {
  it('no app code deletes orders, events or closed days', () => {
    const offenders = files(path.resolve('src')).filter((file) =>
      /\b(order|event|dayClose)\.(delete|deleteMany)\s*\(/.test(readFileSync(file, 'utf-8'))
    )
    expect(offenders).toEqual([])
  })
})

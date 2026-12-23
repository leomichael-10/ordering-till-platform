import { describe, it, expect } from 'vitest'
import { assertDevDatabase } from '../src/lib/devDbGuard'

function envWith(overrides: Partial<NodeJS.ProcessEnv>): NodeJS.ProcessEnv {
  return {
    DEV_DB_ENDPOINT: 'ep-lively-morning-beuw40jq',
    DATABASE_URL: 'postgresql://user:pw@ep-lively-morning-beuw40jq-pooler.c-9.us-east-2.aws.neon.tech/neondb',
    DIRECT_URL: 'postgresql://user:pw@ep-lively-morning-beuw40jq.c-9.us-east-2.aws.neon.tech/neondb',
    ...overrides,
  } as NodeJS.ProcessEnv
}

describe('assertDevDatabase', () => {
  it('does not throw when both URLs point at the dev endpoint (ignoring -pooler)', () => {
    expect(() => assertDevDatabase(envWith({}))).not.toThrow()
  })

  it('throws when DATABASE_URL points at a different endpoint', () => {
    expect(() =>
      assertDevDatabase(
        envWith({ DATABASE_URL: 'postgresql://user:pw@ep-jolly-lab-beh3h3pg-pooler.c-9.us-east-2.aws.neon.tech/neondb' })
      )
    ).toThrow(/DEV_DB_ENDPOINT/)
  })

  it('throws when DIRECT_URL points at a different endpoint', () => {
    expect(() =>
      assertDevDatabase(
        envWith({ DIRECT_URL: 'postgresql://user:pw@ep-jolly-lab-beh3h3pg.c-9.us-east-2.aws.neon.tech/neondb' })
      )
    ).toThrow(/DEV_DB_ENDPOINT/)
  })

  it('throws when DEV_DB_ENDPOINT is not set', () => {
    expect(() => assertDevDatabase(envWith({ DEV_DB_ENDPOINT: undefined }))).toThrow(/DEV_DB_ENDPOINT/)
  })

  it('throws when DATABASE_URL or DIRECT_URL is missing', () => {
    expect(() => assertDevDatabase(envWith({ DATABASE_URL: undefined }))).toThrow()
    expect(() => assertDevDatabase(envWith({ DIRECT_URL: undefined }))).toThrow()
  })

  it('does not throw when both URLs point at a local test database', () => {
    expect(() =>
      assertDevDatabase(
        envWith({
          DATABASE_URL: 'postgresql://postgres:pw@localhost:54329/casheir_test',
          DIRECT_URL: 'postgresql://postgres:pw@127.0.0.1:54329/casheir_test',
        })
      )
    ).not.toThrow()
  })

  it('throws when only one URL is local and the other is a remote endpoint', () => {
    expect(() =>
      assertDevDatabase(
        envWith({
          DATABASE_URL: 'postgresql://postgres:pw@localhost:54329/casheir_test',
          DIRECT_URL: 'postgresql://user:pw@ep-jolly-lab-beh3h3pg.c-9.us-east-2.aws.neon.tech/neondb',
        })
      )
    ).toThrow(/DEV_DB_ENDPOINT/)
  })

  it('never includes the password in its error message', () => {
    try {
      assertDevDatabase(
        envWith({ DATABASE_URL: 'postgresql://user:super-secret-password@ep-wrong-one-pooler.c-9.us-east-2.aws.neon.tech/neondb' })
      )
      throw new Error('expected assertDevDatabase to throw')
    } catch (error) {
      expect(String(error)).not.toContain('super-secret-password')
    }
  })
})

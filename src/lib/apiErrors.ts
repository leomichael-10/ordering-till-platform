import { NextResponse } from 'next/server'
import { ForbiddenRoleError, MustChangePasswordError, TenantMismatchError, UnauthenticatedError } from './auth'

/** Maps the auth helpers' errors to responses. Another business's data is always a 404. */
export function staffAuthErrorResponse(error: unknown) {
  if (error instanceof UnauthenticatedError) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  }
  if (error instanceof MustChangePasswordError) {
    return NextResponse.json({ error: 'You must change your password before continuing' }, { status: 403 })
  }
  if (error instanceof ForbiddenRoleError) {
    return NextResponse.json({ error: 'Your role cannot do this' }, { status: 403 })
  }
  if (error instanceof TenantMismatchError) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  throw error
}

export async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T
  } catch {
    return null
  }
}

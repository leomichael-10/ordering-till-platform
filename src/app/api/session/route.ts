import { NextResponse } from 'next/server'
import { SESSION_COOKIE_NAME } from '../../../lib/session'

export async function DELETE() {
  const response = NextResponse.json({})
  response.cookies.delete(SESSION_COOKIE_NAME)
  return response
}

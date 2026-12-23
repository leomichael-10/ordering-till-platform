import { describe, it, expect } from 'vitest'
import { reconcileCart, MENU_REFRESH_MS } from '../src/lib/menuRefresh'

const item = (id: string, name: string, available = true) => ({ id, name, available })

describe('reconcileCart (C12)', () => {
  it('refreshes every 30 seconds', () => {
    expect(MENU_REFRESH_MS).toBe(30_000)
  })
  it('keeps the cart when nothing in it changed', () => {
    const cart = { a: { qty: 2, giftQty: 0 } }
    expect(reconcileCart(cart, [item('a', 'Latte')], [item('a', 'Latte'), item('b', 'Mocha')])).toEqual({ cart, removed: [] })
  })
  it('drops a drink that was removed or sold out, and names it', () => {
    const cart = { a: { qty: 2, giftQty: 1 }, b: { qty: 1, giftQty: 0 }, c: { qty: 1, giftQty: 0 } }
    const result = reconcileCart(cart, [item('a', 'Latte'), item('b', 'Mocha'), item('c', 'Tea')], [item('a', 'Latte'), item('b', 'Mocha', false)])
    expect(result.cart).toEqual({ a: { qty: 2, giftQty: 1 } })
    expect(result.removed.sort()).toEqual(['Mocha', 'Tea'])
  })
  it('ignores empty cart entries', () => {
    expect(reconcileCart({ a: { qty: 0, giftQty: 0 } }, [item('a', 'Latte')], []).removed).toEqual([])
  })
})

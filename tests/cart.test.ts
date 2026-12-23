import { describe, it, expect } from 'vitest'
import { addItem, setQty, cartItemCount, reconcileCart, checkCart, orderLinesFor } from '../src/lib/cart'

describe('cart', () => {
  it('addItem starts a new line at qty 1', () => {
    expect(addItem([], 'drink-1')).toEqual([{ menuItemId: 'drink-1', qty: 1 }])
  })

  it('addItem increments an existing line rather than duplicating it', () => {
    expect(addItem([{ menuItemId: 'drink-1', qty: 1 }], 'drink-1')).toEqual([{ menuItemId: 'drink-1', qty: 2 }])
  })

  it('setQty updates an existing line', () => {
    expect(setQty([{ menuItemId: 'drink-1', qty: 1 }], 'drink-1', 5)).toEqual([{ menuItemId: 'drink-1', qty: 5 }])
  })

  it('setQty to 0 removes the line', () => {
    expect(setQty([{ menuItemId: 'drink-1', qty: 1 }], 'drink-1', 0)).toEqual([])
  })

  it('cartItemCount sums qty across all lines', () => {
    expect(cartItemCount([{ menuItemId: 'a', qty: 2 }, { menuItemId: 'b', qty: 3 }])).toBe(5)
  })

  it('addItem does not increment a line past the server\'s max qty of 99', () => {
    expect(addItem([{ menuItemId: 'drink-1', qty: 99 }], 'drink-1')).toEqual([{ menuItemId: 'drink-1', qty: 99 }])
  })

  it('setQty clamps a qty above 99 down to 99', () => {
    expect(setQty([{ menuItemId: 'drink-1', qty: 1 }], 'drink-1', 150)).toEqual([{ menuItemId: 'drink-1', qty: 99 }])
  })

  it('reconcileCart drops lines for menu items that no longer exist', () => {
    const cart = [{ menuItemId: 'a', qty: 1 }, { menuItemId: 'stale', qty: 2 }, { menuItemId: 'b', qty: 1 }]
    expect(reconcileCart(cart, new Set(['a', 'b']))).toEqual([{ menuItemId: 'a', qty: 1 }, { menuItemId: 'b', qty: 1 }])
  })

  it('reconcileCart keeps the cart unchanged when every line is still valid', () => {
    const cart = [{ menuItemId: 'a', qty: 1 }]
    expect(reconcileCart(cart, new Set(['a', 'b']))).toEqual(cart)
  })
})

describe('checkCart (E4)', () => {
  const items = [
    { id: 'a', name: 'Latte', available: true },
    { id: 'b', name: 'Mocha', available: false },
  ]
  it('keeps the name of a drink when it is added', () => {
    expect(addItem([], 'a', 'Latte')).toEqual([{ menuItemId: 'a', qty: 1, name: 'Latte' }])
  })
  it('removes drinks that left the menu or sold out, and names them', () => {
    const result = checkCart([{ menuItemId: 'a', qty: 1 }, { menuItemId: 'b', qty: 2 }, { menuItemId: 'gone', qty: 1, name: 'Tea' }, { menuItemId: 'gone2', qty: 1 }], items)
    expect(result.cart).toEqual([{ menuItemId: 'a', qty: 1 }])
    expect(result.removed).toEqual([
      { name: 'Mocha', reason: 'sold out' },
      { name: 'Tea', reason: 'removed' },
      { name: 'A drink', reason: 'removed' },
    ])
  })
  it('sends only the drink and the quantity to the server', () => {
    expect(orderLinesFor([{ menuItemId: 'a', qty: 2, name: 'Latte' }])).toEqual([{ menuItemId: 'a', qty: 2 }])
  })
})

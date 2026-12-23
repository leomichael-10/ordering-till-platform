import { describe, it, expect } from 'vitest'
import { groupMenu, currentOrderLines } from '../src/lib/menuGroups'

const item = (id: string, category: string | null, priceCents = 1000, available = true) => ({ id, name: `Drink ${id}`, category, priceCents, available })

describe('groupMenu (E3)', () => {
  it('shows no heading at all when nothing has a category', () => {
    expect(groupMenu([item('a', null), item('b', null)])).toEqual({ showPills: false, groups: [{ category: null, items: [item('a', null), item('b', null)] }] })
  })
  it('shows no pills for a single category', () => {
    const result = groupMenu([item('a', 'Hot'), item('b', 'Hot')])
    expect(result.showPills).toBe(false)
    expect(result.groups.map((g) => g.category)).toEqual(['Hot'])
  })
  it('shows pills for 2 or more categories, keeping menu order, with Other last', () => {
    const result = groupMenu([item('a', 'Hot'), item('b', null), item('c', 'Cold'), item('d', 'Hot')])
    expect(result.showPills).toBe(true)
    expect(result.groups.map((g) => g.category)).toEqual(['Hot', 'Cold', 'Other'])
    expect(result.groups[0].items.map((i) => i.id)).toEqual(['a', 'd'])
  })
})

describe('currentOrderLines (E3)', () => {
  it('lists what is in the cart with names, in cart order, and skips drinks no longer on the menu', () => {
    const items = [item('a', null, 4500), item('b', null, 3000)]
    expect(currentOrderLines([{ menuItemId: 'b', qty: 2 }, { menuItemId: 'gone', qty: 1 }, { menuItemId: 'a', qty: 1 }], items)).toEqual([
      { menuItemId: 'b', name: 'Drink b', qty: 2, lineCents: 6000 },
      { menuItemId: 'a', name: 'Drink a', qty: 1, lineCents: 4500 },
    ])
  })
})

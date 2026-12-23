import { describe, it, expect } from 'vitest'
import { cartToOrderLines, changeCartQty, changeGiftQty, draftToPatchLines } from '../src/lib/giftSplit'

describe('cart gifts by quantity (C7)', () => {
  it('turns 3 lattes with 1 gift into a paid line of 2 and a gift line of 1', () => {
    expect(cartToOrderLines({ latte: { qty: 3, giftQty: 1 } }, true)).toEqual([
      { menuItemId: 'latte', qty: 2, isGift: false },
      { menuItemId: 'latte', qty: 1, isGift: true },
    ])
  })
  it('sends no empty lines', () => {
    expect(cartToOrderLines({ a: { qty: 2, giftQty: 2 }, b: { qty: 0, giftQty: 0 }, c: { qty: 1, giftQty: 0 } }, true)).toEqual([
      { menuItemId: 'a', qty: 2, isGift: true },
      { menuItemId: 'c', qty: 1, isGift: false },
    ])
  })
  it('ignores gifts for someone who may not give them', () => {
    expect(cartToOrderLines({ latte: { qty: 3, giftQty: 1 } }, false)).toEqual([{ menuItemId: 'latte', qty: 3, isGift: false }])
  })
  it('keeps the gift count between 0 and the number of drinks', () => {
    expect(changeGiftQty({ qty: 2, giftQty: 2 }, 1)).toEqual({ qty: 2, giftQty: 2 })
    expect(changeGiftQty({ qty: 2, giftQty: 0 }, -1)).toEqual({ qty: 2, giftQty: 0 })
    expect(changeCartQty({ qty: 3, giftQty: 3 }, -1)).toEqual({ qty: 2, giftQty: 2 })
    expect(changeCartQty({ qty: 99, giftQty: 0 }, 1)).toEqual({ qty: 99, giftQty: 0 })
  })
})

describe('editing gifts by quantity (C7)', () => {
  it('keeps a line, marks it all gift, or splits it with a copy at the same price', () => {
    expect(draftToPatchLines([{ lineId: 'l1', qty: 2, giftQty: 0 }])).toEqual([{ lineId: 'l1', qty: 2, isGift: false }])
    expect(draftToPatchLines([{ lineId: 'l1', qty: 2, giftQty: 2 }])).toEqual([{ lineId: 'l1', qty: 2, isGift: true }])
    expect(draftToPatchLines([{ lineId: 'l1', qty: 3, giftQty: 1 }])).toEqual([
      { lineId: 'l1', qty: 2, isGift: false },
      { copyOf: 'l1', qty: 1, isGift: true },
    ])
  })
  it('splits a newly added drink into two new lines', () => {
    expect(draftToPatchLines([{ menuItemId: 'm', qty: 3, giftQty: 1 }])).toEqual([
      { menuItemId: 'm', qty: 2, isGift: false },
      { menuItemId: 'm', qty: 1, isGift: true },
    ])
  })
})

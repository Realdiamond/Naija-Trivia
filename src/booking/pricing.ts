// Order pricing. Pure functions, all amounts in integer cents. The browser never supplies a price.

export type Discount =
  | { type: 'none' }
  | { type: 'coupon'; percent?: number | null; amountCents?: number | null }
  | { type: 'reward' }; // free open-studio code from a 6-week class: covers the whole item

export type PriceInput = {
  unitCents: number;
  seats: number;
  taxPercent: number; // GST, added on top
  taxable: boolean; // gift cards are not taxed
  depositPercent: number; // 0 = pay in full now
  discount: Discount;
  giftBalanceCents?: number; // balance of a gift card the customer entered
};

export type Price = {
  subtotal: number; discount: number; tax: number; total: number;
  dueNow: number; giftApplied: number; chargeNow: number; balanceLater: number;
};

const int = (n: number) => {
  if (!Number.isFinite(n)) throw new Error('bad amount');
  return Math.round(n);
};

export function priceOrder(i: PriceInput): Price {
  if (!Number.isInteger(i.unitCents) || i.unitCents < 0) throw new Error('bad unit price');
  if (!Number.isInteger(i.seats) || i.seats < 1 || i.seats > 50) throw new Error('bad seats');
  if (i.depositPercent < 0 || i.depositPercent > 100) throw new Error('bad deposit');
  const subtotal = i.unitCents * i.seats;
  let discount = 0;
  if (i.discount.type === 'reward') discount = subtotal;
  else if (i.discount.type === 'coupon') {
    if (i.discount.percent) discount = int((subtotal * Math.min(100, Math.max(0, i.discount.percent))) / 100);
    else if (i.discount.amountCents) discount = Math.min(subtotal, Math.max(0, int(i.discount.amountCents)));
  }
  const taxable = subtotal - discount;
  const tax = i.taxable ? int((taxable * i.taxPercent) / 100) : 0;
  const total = taxable + tax;
  const dueNow = i.depositPercent > 0 && i.depositPercent < 100 ? int((total * i.depositPercent) / 100) : total;
  const giftApplied = Math.min(dueNow, Math.max(0, i.giftBalanceCents ?? 0));
  return { subtotal, discount, tax, total, dueNow, giftApplied, chargeNow: dueNow - giftApplied, balanceLater: total - dueNow };
}

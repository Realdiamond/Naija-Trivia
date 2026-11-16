import { describe, expect, it } from 'vitest';
import { priceOrder } from './pricing';

const base = { taxPercent: 5, taxable: true, depositPercent: 0, discount: { type: 'none' } as const };

describe('priceOrder', () => {
  it('adds GST on top', () => {
    expect(priceOrder({ ...base, unitCents: 35000, seats: 1 })).toMatchObject({ subtotal: 35000, tax: 1750, total: 36750, chargeNow: 36750 });
  });
  it('charges a 40% deposit now and the rest later', () => {
    const p = priceOrder({ ...base, unitCents: 12000, seats: 2, depositPercent: 40 });
    expect(p.total).toBe(25200);
    expect(p.dueNow).toBe(10080);
    expect(p.balanceLater).toBe(15120);
  });
  it('applies a percent coupon before tax', () => {
    expect(priceOrder({ ...base, unitCents: 5000, seats: 1, discount: { type: 'coupon', percent: 10 } })).toMatchObject({ discount: 500, tax: 225, total: 4725 });
  });
  it('never discounts more than the subtotal', () => {
    expect(priceOrder({ ...base, unitCents: 2500, seats: 1, discount: { type: 'coupon', amountCents: 99999 } }).total).toBe(0);
  });
  it('reward code makes the item free, including tax', () => {
    expect(priceOrder({ ...base, unitCents: 2500, seats: 1, discount: { type: 'reward' } })).toMatchObject({ total: 0, chargeNow: 0 });
  });
  it('gift card pays part of what is due now', () => {
    const p = priceOrder({ ...base, unitCents: 7000, seats: 1, giftBalanceCents: 5000 });
    expect(p).toMatchObject({ total: 7350, giftApplied: 5000, chargeNow: 2350 });
  });
  it('gift card larger than the order only uses what is needed', () => {
    expect(priceOrder({ ...base, unitCents: 2500, seats: 1, giftBalanceCents: 10000 })).toMatchObject({ giftApplied: 2625, chargeNow: 0 });
  });
  it('gift cards themselves are not taxed', () => {
    expect(priceOrder({ ...base, unitCents: 10000, seats: 1, taxable: false }).total).toBe(10000);
  });
  it('rejects nonsense input', () => {
    expect(() => priceOrder({ ...base, unitCents: -1, seats: 1 })).toThrow();
    expect(() => priceOrder({ ...base, unitCents: 100, seats: 0 })).toThrow();
    expect(() => priceOrder({ ...base, unitCents: 1.5, seats: 1 })).toThrow();
  });
});

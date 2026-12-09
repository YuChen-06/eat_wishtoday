import { describe, expect, it } from 'vitest';
import { formatOfferingPrice } from './display-semantics';

describe('Offering price labels', () => {
  it('shows variable pricing notes and treats legacy amounts as unknown', () => {
    expect(formatOfferingPrice({ price: null, currency: 'CNY', pricingMode: 'variable', pricingNote: '¥1.48/50克' })).toBe('¥1.48/50克');
    expect(formatOfferingPrice({ price: null, currency: 'CNY', pricingMode: 'variable', pricingNote: null })).toBe('价格待补');
    expect(formatOfferingPrice({ price: '8.50', currency: 'CNY', pricingMode: 'variable' })).toBe('价格待补');
  });

  it('keeps fixed missing-price and exact-price labels distinct', () => {
    expect(formatOfferingPrice({ price: null, currency: 'CNY', pricingMode: 'fixed' })).toBe('价格待补');
    expect(formatOfferingPrice({ price: '8.50', currency: 'CNY' })).toBe('¥8.50');
  });
});

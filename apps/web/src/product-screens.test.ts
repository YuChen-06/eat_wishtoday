import { describe, expect, it } from 'vitest';
import { formatOfferingPrice } from './display-semantics';

describe('Offering price labels', () => {
  it('shows variable pricing as on-site pricing even if a legacy price snapshot exists', () => {
    expect(formatOfferingPrice({ price: null, currency: 'CNY', pricingMode: 'variable' })).toBe('价格以现场为准');
    expect(formatOfferingPrice({ price: '8.50', currency: 'CNY', pricingMode: 'variable' })).toBe('价格以现场为准');
  });

  it('keeps fixed missing-price and exact-price labels distinct', () => {
    expect(formatOfferingPrice({ price: null, currency: 'CNY', pricingMode: 'fixed' })).toBe('价格暂缺');
    expect(formatOfferingPrice({ price: '8.50', currency: 'CNY', pricingMode: 'fixed' })).toContain('8.50');
  });
});

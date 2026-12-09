import type { Offering } from '@eat/contracts';

type PriceDisplay = Pick<Offering, 'price' | 'currency' | 'pricingMode' | 'pricingNote'>;

export function formatOfferingPrice(offering: PriceDisplay): string {
  if (offering.pricingMode === 'variable') return offering.pricingNote || '价格待补';
  return offering.price === null
    ? '价格待补'
    : new Intl.NumberFormat('zh-CN', { style: 'currency', currency: offering.currency }).format(Number(offering.price));
}

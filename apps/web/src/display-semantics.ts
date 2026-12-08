type PriceDisplay = { price: string | null; currency: string; pricingMode?: 'fixed' | 'variable' };

export function formatOfferingPrice(offering: PriceDisplay): string {
  if (offering.pricingMode === 'variable') return '价格以现场为准';
  return offering.price === null
    ? '价格暂缺'
    : new Intl.NumberFormat('zh-CN', { style: 'currency', currency: offering.currency }).format(Number(offering.price));
}

import { describe, expect, it } from 'vitest';
import { formatPrice, formatPriceRange } from './formatPrice';

describe('prices', () => {
  it('shows cents only when there are some', () => {
    expect(formatPrice(20)).toBe('$20');
    expect(formatPrice(17.5)).toBe('$17.50');
    expect(formatPriceRange(17.5, 25)).toBe('$17.50–$25');
    expect(formatPriceRange(20, 20)).toBe('$20');
  });
});

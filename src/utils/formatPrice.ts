/** A price as people write it: "$20", "$17.50". */
export function formatPrice(n: number): string {
  return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

/** A price range: "$20", or "$17.50–$25". */
export function formatPriceRange(min: number, max?: number): string {
  return max != null && max !== min ? `${formatPrice(min)}–${formatPrice(max)}` : formatPrice(min);
}

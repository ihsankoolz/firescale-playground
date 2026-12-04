import { describe, expect, it } from 'vitest';
import { formatPrice } from './price.js';

describe('formatPrice', () => {
  it('pads cents', () => expect(formatPrice(905)).toBe('SGD 9.05'));
  it('keeps the sign', () => expect(formatPrice(-150)).toBe('-SGD 1.50'));
});

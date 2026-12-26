import { describe, it, expect } from 'vitest';
import { overlyComplexCalculator } from './orderService';

describe('orderService', () => {
  it('calculates values', () => {
    expect(overlyComplexCalculator(1, 1, 1, 'a')).toBeGreaterThan(0);
  });
});

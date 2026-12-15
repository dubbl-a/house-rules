import { describe, it, test, expect } from 'vitest';
import { add } from '../src/calc';

describe('calc', () => {
  // adds positive numbers
  it('adds', () => {
    expect(add(1, 2)).toBe(3);
  });

  it.each([[1, 1, 2], [2, 2, 4]])('adds %i %i', (a, b, sum) => {
    expect(add(a, b)).toBe(sum);
  });

  describe('edge cases', () => {
    /** zero is neutral */
    // second comment line
    it('adds zero', () => {
      expect(add(0, 5)).toBe(5);
    });

    it.skip('adds negatives', () => {
      expect(add(-1, -1)).toBe(-2);
    });
  });

  describe('nested', () => {
    describe('deep', () => {
      test.only('deep one', () => {
        expect(add(3, 3)).toBe(6);
      });
    });

    it('keeps this one', () => {
      expect(add(2, 3)).toBe(5);
    });
  });
});

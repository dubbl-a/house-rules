import { describe, it, expect } from 'vitest';
import { sharedTests } from './shared';

describe('cond', () => {
  it('listed', () => {
    expect(1).toBe(1);
  });

  process.env.CI && it('only in ci', () => {
    expect(2).toBe(2);
  });
});

describe('voided', () => {
  it('listed', () => {
    expect(1).toBe(1);
  });

  void it('hidden', () => {
    expect(2).toBe(2);
  });
});

describe('shared', () => {
  it('listed', () => {
    expect(1).toBe(1);
  });

  const handles = sharedTests(it);
});

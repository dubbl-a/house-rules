import { describe, it, beforeEach, beforeAll, expect } from 'vitest';
import { helper } from './helper';

describe('setup only', () => {
  const value = 1;
  beforeEach(() => {
    helper(value);
  });

  it('a', () => {
    expect(value).toBe(1);
  });

  it('b', () => {
    expect(value + 1).toBe(2);
  });
});

describe('outer', () => {
  let shared = 0;

  describe('inner', () => {
    beforeAll(() => {
      shared = 1;
    });

    it('only', () => {
      expect(shared).toBe(1);
    });
  });
});

describe('each kept', () => {
  const rows = [[1, 2]];
  it('gone each', () => {
    expect(1).toBe(1);
  });

  it.each(rows)('row %i', (a) => {
    expect(a).toBe(1);
  });
});

describe('nested kept', () => {
  beforeEach(() => {});

  it('gone nested', () => {
    expect(1).toBe(1);
  });

  describe('inner kept', () => {
    it('stays', () => {
      expect(2).toBe(2);
    });
  });
});

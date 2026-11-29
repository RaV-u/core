import { describe, expect, it } from 'vitest';
import { REJECTION_CODES } from '../src/index.js';

describe('REJECTION_CODES', () => {
  it('has no duplicates', () => {
    expect(new Set(REJECTION_CODES).size).toBe(REJECTION_CODES.length);
  });

  it('uses snake_case names', () => {
    for (const code of REJECTION_CODES) {
      expect(code).toMatch(/^[a-z]+(_[a-z]+)*$/);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { formatCompact, formatCount, formatMs, formatRate } from './format';

describe('a reading that rounds onto the next unit takes that unit', () => {
  it('reads a latency that rounds to 1000ms in seconds', () => {
    expect(formatMs(999.4)).toBe('999ms');
    expect(formatMs(999.5)).toBe('1s');
    expect(formatMs(999.96)).toBe('1s');
  });

  it('compacts a rate that rounds to 1000 to k', () => {
    expect(formatRate(999.4)).toBe('999/s');
    expect(formatRate(999.5)).toBe('1k/s');
  });

  it('moves a compact tick to the next unit when it rounds onto it', () => {
    expect(formatCompact(999.5)).toBe('1k');
    expect(formatCompact(999_499)).toBe('999k');
    expect(formatCompact(999_500)).toBe('1M');
    expect(formatCompact(-999_500)).toBe('-1M');
  });

  it('switches a count to M when it rounds to a million', () => {
    expect(formatCount(999_999.4)).toBe('999,999');
    expect(formatCount(999_999.5)).toBe('1M');
  });
});

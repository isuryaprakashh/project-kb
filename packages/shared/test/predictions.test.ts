import { describe, expect, it } from 'vitest';
import { bucketDistance, bucketFor, scorePrediction } from '../src/predictions';

describe('buckets', () => {
  it('maps runs to buckets at the boundaries', () => {
    expect(bucketFor(0)).toBe('0-5');
    expect(bucketFor(5)).toBe('0-5');
    expect(bucketFor(6)).toBe('6-10');
    expect(bucketFor(10)).toBe('6-10');
    expect(bucketFor(11)).toBe('11+');
    expect(bucketFor(36)).toBe('11+');
  });

  it('rejects invalid run counts', () => {
    expect(() => bucketFor(-1)).toThrow();
    expect(() => bucketFor(2.5)).toThrow();
  });

  it('measures distance between buckets', () => {
    expect(bucketDistance('0-5', '11+')).toBe(2);
    expect(bucketDistance('6-10', '11+')).toBe(1);
  });
});

describe('scoring', () => {
  it('gives 10 for the right bucket, 3 for the next one, 0 otherwise', () => {
    expect(scorePrediction('6-10', 9)).toBe(10);
    expect(scorePrediction('0-5', 7)).toBe(3);
    expect(scorePrediction('11+', 8)).toBe(3);
    expect(scorePrediction('11+', 4)).toBe(0);
    expect(scorePrediction('0-5', 14)).toBe(0);
  });
});

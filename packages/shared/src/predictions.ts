/**
 * Prediction buckets and scoring.
 * A fan predicts how many runs (extras included) the next over will produce.
 * Right bucket: 10 points. The bucket next to it: 3 points. Otherwise 0.
 */

export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];

export const POINTS_EXACT = 10;
export const POINTS_ADJACENT = 3;

export function bucketFor(runs: number): Bucket {
  if (!Number.isInteger(runs) || runs < 0) throw new Error(`runs must be a non-negative integer, got ${runs}`);
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function bucketDistance(a: Bucket, b: Bucket): number {
  return Math.abs(BUCKETS.indexOf(a) - BUCKETS.indexOf(b));
}

export function scorePrediction(predicted: Bucket, actualRuns: number): number {
  const d = bucketDistance(predicted, bucketFor(actualRuns));
  if (d === 0) return POINTS_EXACT;
  if (d === 1) return POINTS_ADJACENT;
  return 0;
}

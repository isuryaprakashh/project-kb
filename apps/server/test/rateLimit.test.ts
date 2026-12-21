import { describe, expect, it } from 'vitest';
import { memoryLimiter } from '../src/lib/rateLimit';

const clockAt = () => {
  let now = 1_000_000;
  return { clock: () => now, set: (t: number) => (now = 1_000_000 + t) };
};

describe('sliding-window rate limiter', () => {
  it('allows 5 messages per 10 seconds and then says how long to wait', async () => {
    const t = clockAt();
    const rl = memoryLimiter(5, 10_000, t.clock);
    for (let i = 0; i < 5; i++) {
      t.set(i * 100);
      expect(await rl.hit('u1')).toBe(0);
    }
    t.set(600);
    expect(await rl.hit('u1')).toBe(10);
    expect(await rl.hit('u2')).toBe(0);
    t.set(10_001); // the first hit has left the window
    expect(await rl.hit('u1')).toBe(0);
  });

  it('check() reports the wait without recording a hit', async () => {
    const t = clockAt();
    const rl = memoryLimiter(1, 10_000, t.clock);
    expect(await rl.check('k')).toBe(0);
    expect(await rl.check('k')).toBe(0);
    expect(await rl.hit('k')).toBe(0);
    t.set(1000);
    expect(await rl.check('k')).toBe(9);
  });
});

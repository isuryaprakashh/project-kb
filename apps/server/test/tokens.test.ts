import { describe, expect, it } from 'vitest';
import { TokenService } from '../src/lib/tokens';

describe('TokenService', () => {
  const svc = new TokenService('a-test-secret-that-is-longer-than-thirty-two', '1h');

  it('round-trips claims', async () => {
    const token = await svc.sign({ sub: 'u1', role: 'admin', name: 'A' });
    await expect(svc.verify(token)).resolves.toEqual({ sub: 'u1', role: 'admin', name: 'A' });
  });

  it('rejects a token signed with another secret', async () => {
    const other = new TokenService('another-secret-that-is-longer-than-thirty-two', '1h');
    const token = await other.sign({ sub: 'u1', role: 'admin', name: 'A' });
    await expect(svc.verify(token)).rejects.toThrow();
  });

  it('rejects an expired token', async () => {
    const short = new TokenService('a-test-secret-that-is-longer-than-thirty-two', '-1s');
    const token = await short.sign({ sub: 'u1', role: 'fan', name: 'A' });
    await expect(svc.verify(token)).rejects.toThrow();
  });
});

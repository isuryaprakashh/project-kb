import { SignJWT, jwtVerify } from 'jose';
import type { Role } from '@krikbuzz/shared';

export interface TokenClaims {
  sub: string;
  role: Role;
  name: string;
}

export class TokenService {
  private readonly key: Uint8Array;

  constructor(
    secret: string,
    private readonly expiresIn: string,
  ) {
    this.key = new TextEncoder().encode(secret);
  }

  sign(claims: TokenClaims): Promise<string> {
    return new SignJWT({ role: claims.role, name: claims.name })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.sub)
      .setIssuedAt()
      .setIssuer('krikbuzz')
      .setExpirationTime(this.expiresIn)
      .sign(this.key);
  }

  /** Throws on a bad signature, wrong algorithm or expired token. */
  async verify(token: string): Promise<TokenClaims> {
    const { payload } = await jwtVerify(token, this.key, { algorithms: ['HS256'], issuer: 'krikbuzz' });
    const role = payload.role;
    if (typeof payload.sub !== 'string' || (role !== 'fan' && role !== 'admin')) {
      throw new Error('malformed token');
    }
    return { sub: payload.sub, role, name: typeof payload.name === 'string' ? payload.name : '' };
  }
}

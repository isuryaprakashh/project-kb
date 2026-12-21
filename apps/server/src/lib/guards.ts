import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '@krikbuzz/shared';
import { forbidden, unauthorized } from './errors';
import type { TokenClaims, TokenService } from './tokens';

declare module 'fastify' {
  interface FastifyRequest {
    user?: TokenClaims;
  }
}

export type Guard = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

/** Requires a valid `Authorization: Bearer <token>` header. */
export function requireAuth(tokens: TokenService): Guard {
  return async (req) => {
    const header = req.headers.authorization;
    const match = header?.match(/^Bearer\s+(.+)$/i);
    if (!match?.[1]) throw unauthorized();
    try {
      req.user = await tokens.verify(match[1]);
    } catch {
      throw unauthorized('Your session is not valid. Sign in again.');
    }
  };
}

/** Requires auth and one of the given roles. Roles are checked on the server only. */
export function requireRole(tokens: TokenService, ...roles: Role[]): Guard {
  const auth = requireAuth(tokens);
  return async (req, reply) => {
    await auth(req, reply);
    if (!req.user || !roles.includes(req.user.role)) throw forbidden();
  };
}

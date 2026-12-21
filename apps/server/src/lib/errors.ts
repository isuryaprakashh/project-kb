import type { ZodType } from 'zod';

/** Thrown from services and routes; the error handler turns it into `{ error, message, details? }`. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, 'validation_error', message, details);
export const unauthorized = (message = 'Sign in to do this.', code = 'unauthorized') => new HttpError(401, code, message);
export const forbidden = (message = 'You do not have permission to do this.') => new HttpError(403, 'forbidden', message);
export const notFound = (message = 'Not found.') => new HttpError(404, 'not_found', message);
export const conflict = (code: string, message: string) => new HttpError(409, code, message);
export const tooManyRequests = (retryAfter: number, message = 'Too many requests. Slow down.') =>
  new HttpError(429, 'rate_limited', message, { retryAfter });

/** Validate untrusted input with a zod schema or throw a 400. */
export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw badRequest('Request is not valid.', details);
  }
  return result.data;
}

/** True for a Postgres unique-constraint violation (code 23505), however the driver wraps it. */
export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
}

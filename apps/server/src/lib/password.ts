import bcrypt from 'bcryptjs';

const COST = 10;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, COST);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * A real bcrypt hash of a random string. Comparing against it when the email
 * is unknown keeps login timing the same whether or not the account exists.
 */
export const DUMMY_HASH = bcrypt.hashSync('krikbuzz-timing-equaliser', COST);

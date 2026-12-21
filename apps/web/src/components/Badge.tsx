import { hueOf } from '../lib/format';

/** A coloured circle with short text: team codes and fan initials. */
export function Badge({ label, seed = label, size = 32 }: { label: string; seed?: string; size?: number }) {
  return (
    <span
      className="badge"
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${hueOf(seed)} 55% 36%)` }}
    >
      {label}
    </span>
  );
}

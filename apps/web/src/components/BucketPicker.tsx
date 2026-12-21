import { useRef } from 'react';
import { BUCKETS, type Bucket } from '@krikbuzz/shared';
import { bucketLabel } from '../lib/format';

const HINTS: Record<Bucket, string> = { '0-5': 'Quiet', '6-10': 'Par', '11+': 'Big over' };

interface Props {
  label: string;
  value: Bucket | null;
  disabled?: boolean;
  onChange: (b: Bucket) => void;
}

/** Radio group with roving focus: one tab stop, arrow keys move and select. */
export function BucketPicker({ label, value, disabled, onChange }: Props) {
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const stop = Math.max(0, BUCKETS.findIndex((b) => b === value));

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (index + step + BUCKETS.length) % BUCKETS.length;
    onChange(BUCKETS[next]!);
    tiles.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-label={label} className="buckets">
      {BUCKETS.map((b, i) => (
        <button
          key={b}
          ref={(el) => void (tiles.current[i] = el)}
          type="button"
          role="radio"
          aria-checked={value === b}
          tabIndex={i === stop ? 0 : -1}
          disabled={disabled}
          className="bucket"
          onClick={() => onChange(b)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          <span className="bucket__range">{bucketLabel(b)}</span>
          <span className="bucket__unit">{HINTS[b]}</span>
        </button>
      ))}
    </div>
  );
}

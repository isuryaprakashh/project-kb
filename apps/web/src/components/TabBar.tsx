import type { ReactNode } from 'react';

export type Tab = 'live' | 'predict' | 'chat' | 'ask' | 'board';

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  {
    id: 'live',
    label: 'Live',
    icon: <path d="M12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" />,
  },
  { id: 'predict', label: 'Predict', icon: <path d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10M12 11.5v1" /> },
  { id: 'chat', label: 'Chat', icon: <path d="M4 5h16v11H9l-5 4z" /> },
  { id: 'ask', label: 'Ask', icon: <path d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17.2v.3" /> },
  { id: 'board', label: 'Board', icon: <path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7" /> },
];

export function TabBar({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="tabbar" aria-label="Match sections">
      {TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          className="tabbar__item"
          aria-current={active === t.id ? 'page' : undefined}
          onClick={() => onChange(t.id)}
        >
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {t.icon}
          </svg>
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { ChatMessage, PublicUser } from '@krikbuzz/shared';
import { ApiError, api } from '../lib/api';
import { useCountdown } from '../lib/browser';
import { initials, plural } from '../lib/format';
import { errorMessage, useAsync } from '../lib/useAsync';
import { useOnMessage, useOnReconnect, type Subscribe } from '../lib/useMatchFeed';
import { Badge } from './Badge';
import { Card, Empty, Loadable, SignInPrompt } from './StateViews';

const MAX_LENGTH = 280;
const DEFAULT_RETRY_SECONDS = 10;

export function ChatPanel({ user, subscribe, onSignIn }: { user: PublicUser | null; subscribe: Subscribe; onSignIn: () => void }) {
  const [live, setLive] = useState<ChatMessage[]>([]);
  useOnMessage(subscribe, 'chat', (msg) => setLive((prev) => [...prev, msg]));
  const load = useCallback(async () => (await api.chat()).messages, []);
  const [initial, reload] = useAsync(load);
  useOnReconnect(subscribe, () => void reload());

  const messages = useMemo(() => {
    const stored = initial.state === 'ready' ? initial.data : [];
    return [...new Map([...stored, ...live].map((m) => [m.id, m])).values()];
  }, [initial, live]);

  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages.length, initial.state]);

  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const [blocked, setBlocked] = useState<{ text: string; reason: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wait = useCountdown(retryUntil);

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    setBlocked(null);
    setError(null);
    try {
      const { message } = await api.sendChat(body);
      setLive((prev) => [...prev, message]);
      setText('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setRetryUntil(Date.now() + (err.details?.retryAfter ?? DEFAULT_RETRY_SECONDS) * 1000);
      } else if (err instanceof ApiError && err.status === 422) {
        setBlocked({ text: body, reason: err.details?.reason ?? err.message });
        setText('');
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Chat">
      <p className="chat__info">
        {messages.length > 0 && `${plural(new Set(messages.map((m) => m.user.id)).size, 'fan')} chatting · `}AI moderated · 5 messages / 10 s
      </p>
      <Loadable result={initial} onRetry={() => void reload()}>
        {() =>
          messages.length === 0 ? (
            <Empty title="NO MESSAGES YET">Say something about the match.</Empty>
          ) : (
            <ul className="chat" ref={list} role="log" aria-label="Chat messages">
              {messages.map((m) => (
                <li key={m.id} className={`chat__row${m.user.id === user?.id ? ' chat__row--me' : ''}`}>
                  {m.user.id !== user?.id && <Badge label={initials(m.user.name)} seed={m.user.name} size={28} />}
                  <div className="chat__msg">
                    <span className="chat__name">{m.user.name}</span>
                    <span>{m.text}</span>
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Loadable>

      {!user ? (
        <SignInPrompt text="Sign in to chat" onSignIn={onSignIn} />
      ) : (
        <form className="composer" onSubmit={(e) => void send(e)}>
          {blocked && (
            <p className="form__error" role="alert">
              <s>{blocked.text}</s>
              <br />
              Blocked by moderation: {blocked.reason}
            </p>
          )}
          <p className="visually-hidden" role="status">
            {wait > 0 ? 'Slow down' : ''}
          </p>
          {wait > 0 && (
            <p className="notice notice--warn" aria-hidden="true">
              Slow down. You can send again in {wait}s
            </p>
          )}
          {error && (
            <p className="form__error" role="alert">
              {error}
            </p>
          )}
          <div className="composer__row">
            <label htmlFor="chat-text" className="visually-hidden">
              Message
            </label>
            <input id="chat-text" className="pill-input" value={text} maxLength={MAX_LENGTH} autoComplete="off" placeholder="Say something…" onChange={(e) => setText(e.target.value)} />
            <button type="submit" className="send" disabled={busy || wait > 0 || !text.trim()} aria-label={wait > 0 ? `Send (wait ${wait}s)` : 'Send'}>
              {wait > 0 ? wait : '➤'}
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}

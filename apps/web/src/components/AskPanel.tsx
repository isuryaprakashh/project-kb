import { useEffect, useRef, useState, type FormEvent } from 'react';
import { type AskResponse } from '@krikbuzz/shared';
import { api } from '../lib/api';
import { speak, speechInputSupported, useSpeechInput } from '../lib/speech';
import { errorMessage } from '../lib/useAsync';

const SUGGESTIONS = ['Who is the top scorer?', 'Best bowling figures?', 'How many extras?', 'What’s the run rate?'];
const MAX_LENGTH = 300;

type Turn = { id: number; question: string; result?: AskResponse; error?: string };

export function AskPanel() {
  const [thread, setThread] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const nextId = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const latest = thread.at(-1);
  const pending = thread.some((t) => !t.result && !t.error);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [thread]);

  async function ask(question: string, viaVoice = false) {
    const q = question.trim();
    if (!q || pending) return;
    const id = nextId.current++;
    const patch = (turn: Partial<Turn>) => setThread((prev) => prev.map((t) => (t.id === id ? { ...t, ...turn } : t)));
    setThread((prev) => [...prev, { id, question: q }]);
    setText('');
    try {
      const result = await api.ask(q);
      patch({ result });
      if (viaVoice) speak(result.answer);
    } catch (err) {
      patch({ error: errorMessage(err) });
    }
  }

  const voice = useSpeechInput((transcript, final) => {
    setText(transcript);
    if (final) void ask(transcript, true);
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(text);
  };

  return (
    <section className="card" aria-labelledby="ask-title">
      <h2 id="ask-title" className="card__title card__title--lg">
        Ask the match
      </h2>
      <p className="muted">Answers come only from this match’s stored balls. No data, no guess.</p>
      <div className="chips">
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" className="suggestion" disabled={pending} onClick={() => void ask(s)}>
            {s}
          </button>
        ))}
      </div>

      {thread.length > 0 && (
        <div className="qa" ref={list}>
          {thread.map((t) => (
            <div key={t.id} className="qa__turn">
              <p className="qa__bubble qa__bubble--q">{t.question}</p>
              {t.error ? (
                <p className="form__error" role="alert">
                  {t.error}
                </p>
              ) : t.result ? (
                <div className={`qa__bubble qa__bubble--a${t.result.answerable ? '' : ' qa__bubble--none'}`}>
                  <span className={`qa__tag${t.result.answerable ? '' : ' qa__tag--none'}`}>
                    {t.result.answerable ? 'From the match data' : 'Not in the data, so no guess'}
                  </span>
                  <span>{t.result.answer}</span>
                </div>
              ) : (
                <p className="qa__bubble qa__bubble--a">
                  <span className="spinner" aria-hidden="true" /> Checking the balls…
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      <p className="visually-hidden" aria-live="polite">
        {latest?.result?.answer ?? latest?.error ?? ''}
      </p>

      <form className="composer__row" onSubmit={submit}>
        <label htmlFor="ask-text" className="visually-hidden">
          Ask a question
        </label>
        <input
          id="ask-text"
          className="pill-input"
          value={text}
          maxLength={MAX_LENGTH}
          autoComplete="off"
          placeholder="Ask about this match…"
          onChange={(e) => setText(e.target.value)}
        />
        {speechInputSupported && (
          <button type="button" className="icon-btn icon-btn--light" aria-label="Ask by voice" aria-pressed={voice.listening} onClick={voice.toggle}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </button>
        )}
        <button type="submit" className="btn btn--lime btn--sm" disabled={pending || !text.trim()}>
          Ask
        </button>
      </form>
    </section>
  );
}

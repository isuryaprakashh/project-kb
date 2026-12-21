import { useEffect, useRef, useState } from 'react';

// Web Speech API: not in lib.dom, so describe only what we use.
interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

const Ctor: RecognitionCtor | undefined =
  (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

export const speechInputSupported = Boolean(Ctor);

export function speak(text: string) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

/** Push-to-talk. `onText` gets the running transcript; `final` is true on the last one. */
export function useSpeechInput(onText: (text: string, final: boolean) => void) {
  const [listening, setListening] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const latest = useRef(onText);
  latest.current = onText;

  useEffect(() => () => recognition.current?.stop(), []);

  function toggle() {
    if (!Ctor) return;
    if (recognition.current) return recognition.current.stop();
    const r = new Ctor();
    r.lang = 'en-IN';
    r.interimResults = true;
    r.onresult = (e) => {
      const last = e.results[e.results.length - 1];
      if (last?.[0]) latest.current(last[0].transcript, last.isFinal);
    };
    r.onend = r.onerror = () => {
      recognition.current = null;
      setListening(false);
    };
    recognition.current = r;
    setListening(true);
    r.start();
  }

  return { listening, toggle };
}

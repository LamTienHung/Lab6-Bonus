import { useId, useRef, useState, type FormEvent } from 'react';

const REPEAT_GUARD_MS = 600;

export function Composer({ onSubmit }: { onSubmit: (caption: string) => Promise<void> }) {
  const id = useId();
  const [caption, setCaption] = useState('');
  const [error, setError] = useState<string | null>(null);
  // A ref, not state: a burst of clicks fires before React can re-render a disabled button
  const last = useRef({ text: '', at: 0 });

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const text = caption.trim();
    if (!text) {
      setError('Write something first.');
      return;
    }
    const now = Date.now();
    if (last.current.text === text && now - last.current.at < REPEAT_GUARD_MS) return;
    last.current = { text, at: now };
    try {
      await onSubmit(text);
      setCaption('');
      setError(null);
    } catch {
      last.current = { text: '', at: 0 };
      setError('Could not sign in. Check your connection and try again.'); // the text stays in the box
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate>
      <label htmlFor={id}>What happened?</label>
      <textarea
        id={id}
        rows={3}
        maxLength={500}
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        aria-invalid={error !== null}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <p id={`${id}-error`} className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit">Post</button>
    </form>
  );
}

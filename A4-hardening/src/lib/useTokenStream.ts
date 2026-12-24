import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { createFrameBatcher } from './frameBatcher';

export type StreamStatus = 'idle' | 'streaming' | 'done' | 'stopped' | 'error';

export function useTokenStream(url: string) {
  const [output, setOutput] = useState({ text: '', updates: 0 });
  const [status, setStatus] = useState<StreamStatus>('idle');
  const controller = useRef<AbortController | null>(null);

  const stop = useCallback(() => controller.current?.abort(), []);
  useEffect(() => stop, [stop]); // leaving the page ends the request

  const start = useCallback(async () => {
    stop();
    const current = new AbortController();
    controller.current = current;
    setOutput({ text: '', updates: 0 });
    setStatus('streaming');

    // One update per frame, and marked as a transition: a click or key press interrupts it
    const batcher = createFrameBatcher((chunk) =>
      startTransition(() => setOutput((o) => ({ text: o.text + chunk, updates: o.updates + 1 }))),
    );
    try {
      const res = await fetch(url, { signal: current.signal });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        batcher.push(value);
      }
      batcher.flush();
      setStatus('done');
    } catch {
      batcher.cancel();
      // A newer start() owns the state now; do not overwrite it
      if (controller.current === current) setStatus(current.signal.aborted ? 'stopped' : 'error');
    }
  }, [url, stop]);

  return { ...output, status, start, stop };
}

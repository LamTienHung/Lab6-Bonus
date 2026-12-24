import { useTokenStream, type StreamStatus } from '../lib/useTokenStream';

const MESSAGE: Record<StreamStatus, string> = {
  idle: 'Ready.',
  streaming: 'Generating…',
  done: 'Finished.',
  stopped: 'Stopped.',
  error: 'The stream failed. Try again.',
};

export function StreamPanel() {
  const { text, updates, status, start, stop } = useTokenStream('/api/v2/ai/stream');
  const streaming = status === 'streaming';

  return (
    <section aria-labelledby="stream-title">
      <h2 id="stream-title">Streamed summary</h2>
      <div className="actions">
        <button type="button" onClick={() => void start()}>
          {streaming ? 'Restart' : 'Generate'}
        </button>
        <button type="button" onClick={stop} aria-disabled={!streaming}>
          Stop
        </button>
      </div>
      {/* Only the status is announced; reading out every token would flood a screen reader */}
      <p role="status">{MESSAGE[status]}</p>
      {/* Focusable, so keyboard users can scroll it */}
      <div className="output" tabIndex={0} role="region" aria-label="Generated text">
        {text}
      </div>
      <p>
        <span data-testid="tokens">{text.split(' ').length - 1}</span> tokens in{' '}
        <span data-testid="updates">{updates}</span> screen updates
      </p>
    </section>
  );
}

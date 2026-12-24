import type { Draft } from '../feed';

interface Props {
  draft: Draft;
  onRetry: (draft: Draft) => void;
  onDismiss: (clientRequestId: string) => void;
}

const LABEL = { sending: 'Sending…', pending: 'Pending Sync', failed: 'Not posted' } as const;

export function DraftCard({ draft, onRetry, onDismiss }: Props) {
  return (
    <li className={`card ${draft.status}`}>
      <p>{draft.caption}</p>
      <span className="badge">{LABEL[draft.status]}</span>
      {draft.status === 'failed' && (
        <p className="error" role="alert">
          The server refused this post: {draft.error}
        </p>
      )}
      {draft.status !== 'sending' && (
        <div className="actions">
          <button type="button" onClick={() => onRetry(draft)} aria-label={`Retry: ${draft.caption}`}>
            Retry
          </button>
          <button
            type="button"
            onClick={() => onDismiss(draft.clientRequestId)}
            aria-label={`Discard: ${draft.caption}`}
          >
            Discard
          </button>
        </div>
      )}
    </li>
  );
}

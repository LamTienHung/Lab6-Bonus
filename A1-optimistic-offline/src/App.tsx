import { useSyncExternalStore } from 'react';
import { Composer } from './components/Composer';
import { DraftCard } from './components/DraftCard';
import { useFeed } from './useFeed';

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

export default function App() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine);
  const { feed, loadError, submit, retry, dismiss } = useFeed();

  return (
    <main>
      <h1>Evidence feed</h1>
      <p role="status" className="connection">
        {online ? 'Online' : 'Offline. New posts are saved on this device and sent when you reconnect.'}
      </p>
      <Composer onSubmit={submit} />
      {loadError && online && (
        <p className="error" role="alert">
          The feed could not be loaded.
        </p>
      )}
      <h2>Latest posts</h2>
      <ul>
        {feed.drafts.map((draft) => (
          <DraftCard
            key={draft.clientRequestId}
            draft={draft}
            onRetry={retry}
            onDismiss={(clientRequestId) => void dismiss(clientRequestId)}
          />
        ))}
        {feed.posts.map((post) => (
          <li key={post.clientRequestId} className="card">
            <p>{post.caption}</p>
            <small>
              {post.username}, <time dateTime={post.createdAt}>{new Date(post.createdAt).toLocaleString()}</time>
            </small>
          </li>
        ))}
      </ul>
    </main>
  );
}

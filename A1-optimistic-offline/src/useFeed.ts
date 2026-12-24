import { startTransition, useCallback, useEffect, useOptimistic, useReducer, useRef, useState } from 'react';
import { emptyFeed, feedReducer, PostSchema, upsertDraft, type Draft } from './feed';
import { createPost, fetchPosts, RejectedError } from './lib/api';
import { getIdentity } from './lib/identity';
import { outbox } from './lib/outbox';

export function useFeed() {
  const [state, dispatch] = useReducer(feedReducer, emptyFeed);
  // Shown only while a send action runs; React drops it afterwards, so a "Sending" card can never get stuck
  const [feed, showSending] = useOptimistic(state, upsertDraft);
  const [loadError, setLoadError] = useState(false);
  const inFlight = useRef(new Set<string>());
  const flushing = useRef(false);

  // Sends one draft. Resolves true when the server answered (accepted or refused), false on a network problem.
  const deliver = useCallback(async (draft: Draft): Promise<boolean> => {
    const { clientRequestId } = draft;
    if (inFlight.current.has(clientRequestId)) return true;
    inFlight.current.add(clientRequestId);
    try {
      // Saved before sending: closing the tab mid-request loses nothing, and a repeat is harmless (same key)
      await outbox.put({ ...draft, status: 'pending', error: null });
      if (!navigator.onLine) throw new Error('Offline');
      const post = await createPost(draft);
      await outbox.remove(clientRequestId);
      startTransition(() => dispatch({ type: 'confirmed', post }));
      return true;
    } catch (err) {
      const rejected = err instanceof RejectedError;
      const saved: Draft = {
        ...draft,
        status: rejected ? 'failed' : 'pending',
        error: err instanceof Error ? err.message : 'Unknown error',
      };
      await outbox.put(saved);
      startTransition(() => dispatch({ type: 'draftSaved', draft: saved }));
      return rejected;
    } finally {
      inFlight.current.delete(clientRequestId);
    }
  }, []);

  const send = useCallback(
    (draft: Draft) =>
      startTransition(async () => {
        showSending({ ...draft, status: 'sending', error: null });
        await deliver(draft);
      }),
    [deliver, showSending],
  );

  // Delivers the queue one by one, oldest first; stops at the first network failure
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      const { uid } = await getIdentity();
      const drafts = await outbox.list(uid);
      for (const draft of drafts) dispatch({ type: 'draftSaved', draft });
      for (const draft of drafts) {
        if (!navigator.onLine) break;
        if (draft.status === 'pending' && !(await deliver(draft))) break;
      }
    } catch (err) {
      console.warn('Queue flush postponed:', err);
    } finally {
      flushing.current = false;
    }
  }, [deliver]);

  const sync = useCallback(async () => {
    await flush();
    try {
      const posts = await fetchPosts();
      dispatch({ type: 'loaded', posts });
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [flush]);

  // On start (drafts left from an earlier session) and every time the connection returns
  useEffect(() => {
    const onOnline = () => void sync();
    onOnline();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [sync]);

  useEffect(() => {
    const { VITE_PUSHER_KEY: key, VITE_PUSHER_CLUSTER: cluster } = import.meta.env;
    if (!key || !cluster) return;
    let disposed = false;
    let teardown = () => {};
    void import('pusher-js').then(({ default: Pusher }) => {
      if (disposed) return;
      const pusher = new Pusher(key, { cluster });
      const channel = pusher.subscribe('posts');
      channel.bind('inserted', (raw: unknown) => {
        const { data: post } = PostSchema.safeParse(raw);
        // The echo of our own active request: its HTTP response confirms the card
        if (!post || inFlight.current.has(post.clientRequestId)) return;
        dispatch({ type: 'confirmed', post });
      });
      teardown = () => {
        channel.unbind_all();
        pusher.unsubscribe('posts');
        pusher.disconnect();
      };
    });
    return () => {
      disposed = true;
      teardown();
    };
  }, []);

  const submit = useCallback(
    async (caption: string) => {
      const { uid } = await getIdentity();
      send({
        clientRequestId: crypto.randomUUID(),
        authorUid: uid,
        caption,
        createdAt: new Date().toISOString(),
        status: 'sending',
        error: null,
      });
    },
    [send],
  );

  const dismiss = useCallback(async (clientRequestId: string) => {
    await outbox.remove(clientRequestId);
    dispatch({ type: 'draftRemoved', clientRequestId });
  }, []);

  return { feed, loadError, submit, retry: send, dismiss };
}

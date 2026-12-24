import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { emptyFeed, feedReducer, upsertDraft, type Draft, type Post } from '../../src/feed';
import { outbox } from '../../src/lib/outbox';

const draft = (over: Partial<Draft> = {}): Draft => ({
  clientRequestId: crypto.randomUUID(),
  authorUid: 'me',
  caption: 'Hello',
  createdAt: '2026-12-24T10:00:00.000Z',
  status: 'pending',
  error: null,
  ...over,
});
const postOf = (d: Draft): Post => ({
  _id: `id-${d.clientRequestId}`,
  authorUid: d.authorUid,
  username: 'Me',
  caption: d.caption,
  clientRequestId: d.clientRequestId,
  createdAt: d.createdAt,
});

it('a confirmed post replaces its draft, and a second arrival changes nothing', () => {
  const d = draft();
  let state = feedReducer(emptyFeed, { type: 'draftSaved', draft: d });
  state = feedReducer(state, { type: 'confirmed', post: postOf(d) });
  state = feedReducer(state, { type: 'confirmed', post: postOf(d) });
  expect(state).toEqual({ posts: [postOf(d)], drafts: [] });
});

it('an optimistic card is not re-added once the post is confirmed', () => {
  const d = draft();
  const state = feedReducer(emptyFeed, { type: 'confirmed', post: postOf(d) });
  expect(upsertDraft(state, { ...d, status: 'sending' }).drafts).toEqual([]);
});

it('a full load clears drafts the server already has', () => {
  const d = draft();
  const state = feedReducer({ posts: [], drafts: [d] }, { type: 'loaded', posts: [postOf(d)] });
  expect(state.drafts).toEqual([]);
});

it('the outbox returns only my drafts, oldest first', async () => {
  const newer = draft({ createdAt: '2026-12-24T12:00:00.000Z' });
  const older = draft({ createdAt: '2026-12-24T11:00:00.000Z' });
  await outbox.put(newer);
  await outbox.put(older);
  await outbox.put(draft({ authorUid: 'someone-else' }));
  expect(await outbox.list('me')).toEqual([older, newer]);
  await outbox.remove(older.clientRequestId);
  expect(await outbox.list('me')).toEqual([newer]);
});

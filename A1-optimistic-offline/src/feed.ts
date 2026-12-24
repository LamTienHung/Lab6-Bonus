import { z } from 'zod';

export const PostSchema = z.object({
  _id: z.string().min(1),
  authorUid: z.string(),
  username: z.string(),
  caption: z.string(),
  clientRequestId: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type Post = z.infer<typeof PostSchema>;

// A post the server has not confirmed yet. The same record is what IndexedDB stores.
export const DraftSchema = z.object({
  clientRequestId: z.uuid(),
  authorUid: z.string(),
  caption: z.string(),
  createdAt: z.iso.datetime(),
  status: z.enum(['sending', 'pending', 'failed']),
  error: z.string().nullable(),
});
export type Draft = z.infer<typeof DraftSchema>;

export interface FeedState {
  posts: Post[]; // confirmed, newest first
  drafts: Draft[]; // newest first
}

export type FeedAction =
  | { type: 'loaded'; posts: Post[] }
  | { type: 'confirmed'; post: Post } // api response or Pusher event, whichever comes first
  | { type: 'draftSaved'; draft: Draft }
  | { type: 'draftRemoved'; clientRequestId: string };

export const emptyFeed: FeedState = { posts: [], drafts: [] };

function withPosts(state: FeedState, posts: Post[]): FeedState {
  const known = new Set(state.posts.map((p) => p._id));
  const merged = [...posts.filter((p) => !known.has(p._id)), ...state.posts];
  const delivered = new Set(merged.map((p) => p.clientRequestId));
  return {
    posts: merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    drafts: state.drafts.filter((d) => !delivered.has(d.clientRequestId)),
  };
}

export function upsertDraft(state: FeedState, draft: Draft): FeedState {
  const { clientRequestId } = draft;
  // Already delivered: a late optimistic or queue update must not bring the card back as a duplicate
  if (state.posts.some((p) => p.clientRequestId === clientRequestId)) return state;
  const exists = state.drafts.some((d) => d.clientRequestId === clientRequestId);
  return {
    ...state,
    drafts: exists
      ? state.drafts.map((d) => (d.clientRequestId === clientRequestId ? draft : d))
      : [draft, ...state.drafts],
  };
}

export function feedReducer(state: FeedState, action: FeedAction): FeedState {
  switch (action.type) {
    case 'loaded':
      return withPosts(state, action.posts);
    case 'confirmed':
      return withPosts(state, [action.post]);
    case 'draftSaved':
      return upsertDraft(state, action.draft);
    case 'draftRemoved':
      return { ...state, drafts: state.drafts.filter((d) => d.clientRequestId !== action.clientRequestId) };
  }
}

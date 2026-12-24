import { z } from 'zod';
import { PostSchema, type Draft, type Post } from '../feed';
import { getIdentity } from './identity';

const TIMEOUT_MS = 8_000; // a dropped connection must not leave a card "Sending" forever

// The server understood the request and refused it: retrying the same payload cannot help
export class RejectedError extends Error {}

const ErrorBody = z.object({ error: z.string() });

export async function fetchPosts(): Promise<Post[]> {
  const res = await fetch('/api/v2/posts', { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return z.array(PostSchema).parse(await res.json());
}

export async function createPost(draft: Draft): Promise<Post> {
  const token = await (await getIdentity()).getToken();
  const res = await fetch('/api/v2/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ caption: draft.caption, clientRequestId: draft.clientRequestId }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    const message = ErrorBody.safeParse(await res.json().catch(() => null)).data?.error ?? `HTTP ${res.status}`;
    // 408 and 429 are temporary, like 5xx
    const permanent = res.status < 500 && res.status !== 408 && res.status !== 429;
    throw permanent ? new RejectedError(message) : new Error(message);
  }
  return PostSchema.parse(await res.json());
}

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { DraftSchema, type Draft } from '../feed';

interface OutboxDb extends DBSchema {
  drafts: { key: string; value: Draft };
}

let db: Promise<IDBPDatabase<OutboxDb>> | undefined;
const open = () =>
  (db ??= openDB<OutboxDb>('bonus-a1-outbox', 1, {
    upgrade: (d) => void d.createObjectStore('drafts', { keyPath: 'clientRequestId' }),
  }));

// IndexedDB table of undelivered posts; survives reloads and browser restarts
export const outbox = {
  async put(draft: Draft): Promise<void> {
    await (await open()).put('drafts', draft);
  },
  async remove(clientRequestId: string): Promise<void> {
    await (await open()).delete('drafts', clientRequestId);
  },
  // Oldest first, so queued posts reach the server in the order they were written.
  // Filtered by author: one user's queue is never sent with another user's token.
  async list(authorUid: string): Promise<Draft[]> {
    const rows = await (await open()).getAll('drafts');
    return rows
      .flatMap((row) => DraftSchema.safeParse(row).data ?? [])
      .filter((d) => d.authorUid === authorUid)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
};

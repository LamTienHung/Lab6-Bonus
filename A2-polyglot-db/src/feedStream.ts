import { setTimeout as delay } from 'node:timers/promises';
import type { mongo } from 'mongoose';
import { FeedItem, toWire, type FeedItemDoc } from './feedItem';

export type FeedEvent = 'inserted' | 'removed';
export type Publish = (event: FeedEvent, payload: object) => Promise<void>;

const HISTORY_LOST = 286; // the resume token is older than the oplog

function toEvent(change: mongo.ChangeStreamDocument<FeedItemDoc>): [FeedEvent, object] | null {
  if (change.operationType === 'delete') return ['removed', { _id: change.documentKey._id.toString() }];
  if (change.operationType !== 'insert' && change.operationType !== 'update') return null;
  const doc = change.fullDocument;
  if (!doc) return null; // deleted before the lookup ran; its own delete event follows
  // Restoring a post sends "inserted" again; clients de-duplicate by _id
  return doc.hidden ? ['removed', { _id: doc._id.toString() }] : ['inserted', toWire(doc)];
}

// Pipes MongoDB changes to Pusher, one at a time so the order is kept.
// Broadcasting from the change stream (not from the route) covers every writer: api, scripts and moderators.
export async function startFeedStream(publish: Publish): Promise<{ stop: () => Promise<void> }> {
  const collection = FeedItem.collection;
  // Start from "now" explicitly, so writes made while the cursor is opening are not missed
  const ping = await FeedItem.db.db?.command({ ping: 1 });
  const startAtOperationTime = ping?.operationTime as mongo.Timestamp | undefined;
  if (!startAtOperationTime) throw new Error('Change Streams need a MongoDB replica set');

  let token: mongo.ResumeToken | undefined;
  let lost = false;
  let stopped = false;
  let stream: mongo.ChangeStream<FeedItemDoc, mongo.ChangeStreamDocument<FeedItemDoc>> | undefined;

  const loop = (async () => {
    while (!stopped) {
      const from = token ? { resumeAfter: token } : lost ? {} : { startAtOperationTime };
      try {
        stream = collection.watch<FeedItemDoc, mongo.ChangeStreamDocument<FeedItemDoc>>([], {
          fullDocument: 'updateLookup',
          ...from,
        });
        while (!stopped) {
          const change = await stream.next();
          const event = toEvent(change);
          if (event) await publish(...event).catch((err: unknown) => console.error('[realtime]', err));
          token = change._id;
        }
      } catch (err) {
        if (stopped) break;
        console.error('[feed stream] reconnecting:', err);
        if (typeof err === 'object' && err !== null && 'code' in err && err.code === HISTORY_LOST) {
          token = undefined;
          lost = true;
        }
        await delay(1_000);
      } finally {
        await stream?.close().catch(() => {});
      }
    }
  })();

  return {
    stop: async () => {
      stopped = true;
      await stream?.close();
      await loop;
    },
  };
}

import { Schema, model, type Types } from 'mongoose';
import { z } from 'zod';

// Polymorphic documents: one collection, one feed query, different fields per kind
const base = { caption: z.string().trim().min(1).max(500), clientRequestId: z.uuid() };
export const CreateFeedItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('post'), ...base }),
  z.strictObject({ kind: z.literal('reel'), ...base, videoUrl: z.url({ protocol: /^https$/ }) }),
  z.strictObject({ kind: z.literal('streak'), ...base, club: z.string().min(1).max(60), losses: z.int().min(0) }),
]);
export type CreateFeedItem = z.infer<typeof CreateFeedItemSchema>;

export interface FeedItemDoc {
  _id: Types.ObjectId;
  kind: CreateFeedItem['kind'];
  authorUid: string;
  caption: string;
  clientRequestId: string;
  hidden: boolean;
  createdAt: Date;
  videoUrl?: string;
  club?: string;
  losses?: number;
}

const schema = new Schema<FeedItemDoc>(
  {
    authorUid: { type: String, required: true },
    caption: { type: String, required: true },
    clientRequestId: { type: String, required: true },
    hidden: { type: Boolean, default: false },
  },
  { timestamps: true, versionKey: false, discriminatorKey: 'kind', collection: 'feed_items' },
);
schema.index({ createdAt: -1 });
schema.index({ authorUid: 1, clientRequestId: 1 }, { unique: true });

export const FeedItem = model<FeedItemDoc>('FeedItem', schema);
FeedItem.discriminator('post', new Schema({}));
FeedItem.discriminator('reel', new Schema({ videoUrl: { type: String, required: true } }));
FeedItem.discriminator(
  'streak',
  new Schema({ club: { type: String, required: true }, losses: { type: Number, required: true } }),
);

export function toWire({ _id, createdAt, hidden: _hidden, ...rest }: FeedItemDoc) {
  const { kind, authorUid, caption, clientRequestId, videoUrl, club, losses } = rest;
  return {
    _id: _id.toString(),
    kind,
    authorUid,
    caption,
    clientRequestId,
    createdAt: createdAt.toISOString(),
    ...(kind === 'reel' && { videoUrl }),
    ...(kind === 'streak' && { club, losses }),
  };
}

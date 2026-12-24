import { Schema, model, type InferSchemaType } from 'mongoose';
import { z } from 'zod';

const postSchema = new Schema(
  {
    authorUid: { type: String, required: true },
    username: { type: String, required: true },
    caption: { type: String, required: true },
    clientRequestId: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);
postSchema.index({ createdAt: -1 });
// Idempotency lives in the database, not in application code: only one of N concurrent inserts can win.
// Scoped per author so nobody can read another user's post by replaying its key.
postSchema.index({ authorUid: 1, clientRequestId: 1 }, { unique: true });

export const PostModel = model('BonusPost', postSchema);
export type StoredPost = InferSchemaType<typeof postSchema> & { _id: { toString(): string } };

export const CreatePostSchema = z.strictObject({
  caption: z.string().trim().min(1).max(500),
  clientRequestId: z.uuid(),
});

// One wire format for REST responses and Pusher events
export function toWire(post: StoredPost) {
  return {
    _id: post._id.toString(),
    authorUid: post.authorUid,
    username: post.username,
    caption: post.caption,
    clientRequestId: post.clientRequestId,
    createdAt: post.createdAt.toISOString(),
  };
}
export type WirePost = ReturnType<typeof toWire>;

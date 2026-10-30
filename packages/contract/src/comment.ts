import { z } from 'zod';
import { Actor, FrameId, FrameVersion, IsoDateTime, NodeId, Point, ProjectRef, SchemaVersion, Ulid } from './primitives.js';

const Ratio = z.number().min(0).max(1);

export const CommentAnchorSchema = z.strictObject({
  node: NodeId,
  offset: z.strictObject({ x: Ratio, y: Ratio }),
  framePoint: Point,
  textQuote: z.string().min(1).optional(),
});

export const CommentMessageSchema = z.strictObject({
  id: Ulid,
  author: Actor,
  body: z.string().min(1),
  at: IsoDateTime,
});

export const CommentResolutionSchema = z.strictObject({
  status: z.enum(['fixed', 'closed', 'wontfix']),
  by: Actor,
  at: IsoDateTime,
  frameVersion: FrameVersion,
});

export const CommentSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  id: Ulid,
  project: ProjectRef,
  frame: FrameId,
  frameVersion: FrameVersion,
  anchor: CommentAnchorSchema,
  status: z.enum(['open', 'fixed', 'closed', 'wontfix']),
  createdBy: Actor,
  createdAt: IsoDateTime,
  messages: z.array(CommentMessageSchema).min(1),
  resolution: CommentResolutionSchema.optional(),
});
export type Comment = z.infer<typeof CommentSchema>;

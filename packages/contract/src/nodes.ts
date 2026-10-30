import { z } from 'zod';
import { FrameId, FrameVersion, NodeId, SchemaVersion, ThemeName } from './primitives.js';

export const NODE_TEXT_MAX = 200;

/** Bản đồ node của một frame ở một (phiên bản, theme): hộp (toạ độ frame) và chữ của mọi `data-node`. Ghi ở `.studio/nodes/<frame>/<phiên bản>/<theme>.json`. */
export const FrameNodesSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  frame: FrameId,
  version: FrameVersion,
  theme: ThemeName,
  nodes: z.record(
    NodeId,
    z.strictObject({
      rect: z.strictObject({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
      text: z.string().max(NODE_TEXT_MAX),
    }),
  ),
});
export type FrameNodes = z.infer<typeof FrameNodesSchema>;

import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleDriveStreamRequest } from '../../server/src/driveProxy.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  await handleDriveStreamRequest(req, res, { maxChunkBytes: 2 * 1024 * 1024 });
}

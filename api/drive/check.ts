import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleDriveStreamRequest } from '../../server/src/driveProxy.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = req.url || '/';
  req.url = url.includes('check=') ? url : `${url}${url.includes('?') ? '&' : '?'}check=1`;
  await handleDriveStreamRequest(req, res);
}

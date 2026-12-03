import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';

const FILE_ID_REGEX = /^[a-zA-Z0-9_-]{10,120}$/;
const DEFAULT_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB bounded range keeps Vercel < 4.5 MB limit & fast seek

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface ParsedByteRange {
  start: number;
  end: number | null;
}

export function isValidDriveFileId(fileId: string): boolean {
  return FILE_ID_REGEX.test(fileId);
}

/**
 * Parses an HTTP Range header like "bytes=0-" or "bytes=1024-2047".
 */
export function parseRangeHeader(rangeHeader: string | undefined): ParsedByteRange | null {
  if (!rangeHeader) return null;
  const match = rangeHeader.trim().match(/^bytes=(\d+)-(\d*)$/i);
  if (!match) return null;
  const start = Number.parseInt(match[1], 10);
  const end = match[2] ? Number.parseInt(match[2], 10) : null;
  if (!Number.isFinite(start) || start < 0) return null;
  if (end !== null && (!Number.isFinite(end) || end < start)) return null;
  return { start, end };
}

/**
 * Computes a bounded Range header to forward to Google Drive so open-ended
 * requests ("bytes=0-") return fast 206 chunks compatible with serverless limits.
 */
export function buildUpstreamRangeHeader(
  incomingRange: string | undefined,
  maxChunkBytes: number | null = DEFAULT_CHUNK_BYTES,
): string | undefined {
  const parsed = parseRangeHeader(incomingRange);
  if (!parsed) {
    return maxChunkBytes ? `bytes=0-${maxChunkBytes - 1}` : undefined;
  }
  if (!maxChunkBytes) {
    return `bytes=${parsed.start}-${parsed.end !== null ? parsed.end : ''}`;
  }
  const boundedEnd =
    parsed.end !== null
      ? Math.min(parsed.end, parsed.start + maxChunkBytes - 1)
      : parsed.start + maxChunkBytes - 1;
  return `bytes=${parsed.start}-${boundedEnd}`;
}

export interface DriveHtmlDiagnosis {
  kind: 'confirm-form' | 'private' | 'quota' | 'not-found' | 'unknown';
  confirmUrl?: string;
  message: string;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/**
 * Inspects an HTML response from Google Drive to either extract the large-file
 * virus-scan confirmation URL or classify why Drive denied direct access.
 */
export function inspectDriveHtmlResponse(html: string, fileId: string): DriveHtmlDiagnosis {
  const lower = html.toLowerCase();

  if (
    lower.includes('accounts.google.com') ||
    lower.includes('servicelogin') ||
    lower.includes('you need access') ||
    lower.includes('sign in')
  ) {
    return {
      kind: 'private',
      message: 'This Google Drive file is private. Set sharing to "Anyone with the link".',
    };
  }

  if (
    lower.includes('quota exceeded') ||
    lower.includes('too many users have viewed or downloaded') ||
    lower.includes("can't view or download this file at this time")
  ) {
    return {
      kind: 'quota',
      message:
        'Google Drive download quota exceeded for this file right now. Switch to Drive Preview Embed or Local File Sync.',
    };
  }

  if (lower.includes('does not exist') || lower.includes('file not found')) {
    return {
      kind: 'not-found',
      message: 'Google Drive file was not found. Double-check the share URL.',
    };
  }

  // Extract <form id="download-form" action="..."> hidden inputs
  const actionMatch = html.match(/<form[^>]*action=["']([^"']+)["'][^>]*>/i);
  const inputMatches = [...html.matchAll(/<input[^>]*type=["']hidden["'][^>]*>/gi)];

  if (actionMatch || inputMatches.length > 0) {
    const baseAction = decodeHtmlEntities(
      actionMatch?.[1] || 'https://drive.usercontent.google.com/download',
    );
    const params = new URLSearchParams();
    for (const m of inputMatches) {
      const tag = m[0];
      const nameMatch = tag.match(/name=["']([^"']+)["']/i);
      const valMatch = tag.match(/value=["']([^"']*)["']/i);
      if (nameMatch?.[1]) {
        params.set(nameMatch[1], decodeHtmlEntities(valMatch?.[1] ?? ''));
      }
    }
    if (!params.has('id')) params.set('id', fileId);
    if (!params.has('export')) params.set('export', 'download');
    if (!params.has('confirm')) params.set('confirm', 't');

    const url = new URL(baseAction, 'https://drive.usercontent.google.com');
    for (const [k, v] of params.entries()) {
      url.searchParams.set(k, v);
    }

    return {
      kind: 'confirm-form',
      confirmUrl: url.toString(),
      message: 'Bypassing Google Drive large-file virus scan prompt',
    };
  }

  // Legacy confirm=XXXX anchor fallback
  const confirmHref = html.match(/href=["']([^"']*confirm=[^"']+)["']/i);
  if (confirmHref?.[1]) {
    const resolved = new URL(decodeHtmlEntities(confirmHref[1]), 'https://drive.google.com');
    return {
      kind: 'confirm-form',
      confirmUrl: resolved.toString(),
      message: 'Bypassing legacy Google Drive confirm link',
    };
  }

  return {
    kind: 'unknown',
    message: 'Google Drive returned an HTML page instead of a video stream.',
  };
}

function sendJson(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function collectCookies(headers: Headers): string {
  const getSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  const rawList = typeof getSetCookie === 'function' ? getSetCookie.call(headers) : [];
  if (rawList.length === 0) {
    const single = headers.get('set-cookie');
    if (!single) return '';
    return single
      .split(',')
      .map((part) => part.split(';')[0]?.trim())
      .filter(Boolean)
      .join('; ');
  }
  return rawList
    .map((c) => c.split(';')[0]?.trim())
    .filter(Boolean)
    .join('; ');
}

async function fetchDriveStreamResponse(
  fileId: string,
  upstreamRange: string | undefined,
): Promise<{ ok: true; response: Response } | { ok: false; status: number; code: string; error: string }> {
  const initialUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;

  const baseHeaders: Record<string, string> = {
    'User-Agent': BROWSER_UA,
    Accept: '*/*',
  };
  if (upstreamRange) {
    baseHeaders.Range = upstreamRange;
  }

  let res = await fetch(initialUrl, {
    headers: baseHeaders,
    redirect: 'follow',
  });

  // If Google Drive redirects or returns an HTML virus-scan confirmation page, resolve it once
  const contentType = res.headers.get('content-type')?.toLowerCase() || '';
  if (contentType.includes('text/html') || res.url.includes('accounts.google.com')) {
    const html = await res.text();
    if (res.url.includes('accounts.google.com')) {
      return {
        ok: false,
        status: 403,
        code: 'DRIVE_PRIVATE',
        error: 'This Google Drive file is private. Set sharing to "Anyone with the link".',
      };
    }

    const diagnosis = inspectDriveHtmlResponse(html, fileId);
    if (diagnosis.kind === 'confirm-form' && diagnosis.confirmUrl) {
      const cookie = collectCookies(res.headers);
      const retryHeaders: Record<string, string> = { ...baseHeaders };
      if (cookie) retryHeaders.Cookie = cookie;

      res = await fetch(diagnosis.confirmUrl, {
        headers: retryHeaders,
        redirect: 'follow',
      });

      const retryType = res.headers.get('content-type')?.toLowerCase() || '';
      if (retryType.includes('text/html')) {
        const retryHtml = await res.text();
        const retryDiag = inspectDriveHtmlResponse(retryHtml, fileId);
        return {
          ok: false,
          status: retryDiag.kind === 'quota' ? 429 : retryDiag.kind === 'private' ? 403 : 502,
          code:
            retryDiag.kind === 'quota'
              ? 'DRIVE_QUOTA'
              : retryDiag.kind === 'private'
                ? 'DRIVE_PRIVATE'
                : 'DRIVE_HTML_BLOCK',
          error: retryDiag.message,
        };
      }
    } else {
      return {
        ok: false,
        status:
          diagnosis.kind === 'private'
            ? 403
            : diagnosis.kind === 'quota'
              ? 429
              : diagnosis.kind === 'not-found'
                ? 404
                : 502,
        code:
          diagnosis.kind === 'private'
            ? 'DRIVE_PRIVATE'
            : diagnosis.kind === 'quota'
              ? 'DRIVE_QUOTA'
              : diagnosis.kind === 'not-found'
                ? 'DRIVE_NOT_FOUND'
                : 'DRIVE_HTML_BLOCK',
        error: diagnosis.message,
      };
    }
  }

  if (!res.ok && res.status !== 206) {
    return {
      ok: false,
      status: res.status === 404 ? 404 : res.status === 403 ? 403 : 502,
      code: res.status === 404 ? 'DRIVE_NOT_FOUND' : 'DRIVE_UPSTREAM_ERROR',
      error: `Google Drive returned HTTP ${res.status}. Make sure the file is shared as "Anyone with the link".`,
    };
  }

  return { ok: true, response: res };
}

export interface HandleDriveStreamOptions {
  maxChunkBytes?: number | null;
}

/**
 * Handles GET /api/drive/stream?fileId=<FILE_ID> and /api/drive/check?fileId=<FILE_ID>
 * for both Express and Vercel Node.js Serverless Functions.
 */
export async function handleDriveStreamRequest(
  req: IncomingMessage,
  res: ServerResponse,
  options: HandleDriveStreamOptions = {},
): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const fileId = (parsedUrl.searchParams.get('fileId') || '').trim();
  const checkOnly = parsedUrl.searchParams.get('check') === '1' || parsedUrl.pathname.endsWith('/check');

  if (!isValidDriveFileId(fileId)) {
    sendJson(res, 400, { ok: false, code: 'INVALID_FILE_ID', error: 'Invalid Google Drive FILE_ID.' });
    return;
  }

  const incomingRange =
    typeof req.headers.range === 'string' ? req.headers.range : undefined;
  const maxChunkBytes =
    options.maxChunkBytes === undefined ? DEFAULT_CHUNK_BYTES : options.maxChunkBytes;
  const upstreamRange = checkOnly
    ? 'bytes=0-1'
    : buildUpstreamRangeHeader(incomingRange, maxChunkBytes);

  try {
    const result = await fetchDriveStreamResponse(fileId, upstreamRange);
    if (!result.ok) {
      sendJson(res, result.status, { ok: false, code: result.code, error: result.error });
      return;
    }

    const upstream = result.response;
    const rawType = upstream.headers.get('content-type') || 'video/mp4';
    const contentType =
      rawType.includes('application/octet-stream') || rawType === 'binary/octet-stream'
        ? 'video/mp4'
        : rawType;

    if (checkOnly) {
      // Cancel body immediately after header inspection
      await upstream.body?.cancel().catch(() => {});
      sendJson(res, 200, {
        ok: true,
        fileId,
        contentType,
        contentRange: upstream.headers.get('content-range'),
      });
      return;
    }

    res.statusCode = upstream.status === 206 ? 206 : 200;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=60');

    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);

    if (req.method === 'HEAD' || !upstream.body) {
      await upstream.body?.cancel().catch(() => {});
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
    req.on('close', () => {
      nodeStream.destroy();
    });
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream Google Drive request failed.';
    sendJson(res, 502, { ok: false, code: 'DRIVE_PROXY_ERROR', error: message });
  }
}

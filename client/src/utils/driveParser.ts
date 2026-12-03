export interface ParsedGoogleDriveLink {
  ok: true;
  fileId: string;
  streamUrl: string;
  embedUrl: string;
  rawUrl: string;
}

export interface ParsedGoogleDriveError {
  ok: false;
  error: string;
}

export type GoogleDriveParseResult = ParsedGoogleDriveLink | ParsedGoogleDriveError;

const FILE_ID_REGEX = /^[a-zA-Z0-9_-]{10,120}$/;

/**
 * Extracts a Google Drive FILE_ID from common share/view/open/uc/preview URLs
 * and returns both direct stream candidate and iframe preview URLs.
 */
export function parseGoogleDriveUrl(input: string): GoogleDriveParseResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste a Google Drive share URL to continue.' };
  }

  // Allow pasting a raw FILE_ID directly if it matches Drive ID format
  if (!trimmed.includes('://') && !trimmed.includes('/') && FILE_ID_REGEX.test(trimmed)) {
    return buildResult(trimmed, `https://drive.google.com/file/d/${trimmed}/view`);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return {
      ok: false,
      error: 'That does not look like a valid URL. Example: https://drive.google.com/file/d/<FILE_ID>/view',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const isDriveHost =
    host === 'drive.google.com' ||
    host === 'docs.google.com' ||
    host === 'drive.usercontent.google.com';

  if (!isDriveHost) {
    return {
      ok: false,
      error: 'Please enter a Google Drive link (drive.google.com) or switch to Direct Video URL.',
    };
  }

  if (parsed.pathname.includes('/folders/')) {
    return {
      ok: false,
      error: 'That is a Google Drive folder link. Open the video file inside the folder and copy its file share link.',
    };
  }

  // 1. /file/d/<FILE_ID>/... or /d/<FILE_ID>/...
  const pathMatch = parsed.pathname.match(/\/(?:file\/)?d\/([a-zA-Z0-9_-]{10,120})/);
  if (pathMatch?.[1] && FILE_ID_REGEX.test(pathMatch[1])) {
    return buildResult(pathMatch[1], trimmed);
  }

  // 2. ?id=<FILE_ID> (open?id=..., uc?id=..., download?id=...)
  const queryId = parsed.searchParams.get('id')?.trim();
  if (queryId && FILE_ID_REGEX.test(queryId)) {
    return buildResult(queryId, trimmed);
  }

  return {
    ok: false,
    error: 'Could not find a Google Drive FILE_ID in that URL. Expected /file/d/<FILE_ID>/view or ?id=<FILE_ID>.',
  };
}

function buildResult(fileId: string, rawUrl: string): ParsedGoogleDriveLink {
  const encodedId = encodeURIComponent(fileId);
  return {
    ok: true,
    fileId,
    rawUrl,
    streamUrl: `/api/drive/stream?fileId=${encodedId}`,
    embedUrl: `https://drive.google.com/file/d/${encodedId}/preview`,
  };
}

export function resolveDriveProxyUrl(fileId: string, apiBase = ''): string {
  const cleanBase = apiBase.replace(/\/+$/, '');
  return `${cleanBase}/api/drive/stream?fileId=${encodeURIComponent(fileId)}`;
}

export function resolveDriveCheckUrl(fileId: string, apiBase = ''): string {
  const cleanBase = apiBase.replace(/\/+$/, '');
  return `${cleanBase}/api/drive/check?fileId=${encodeURIComponent(fileId)}`;
}

export function validateDirectVideoUrl(input: string): { ok: true; url: string; isHls: boolean } | { ok: false; error: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a direct video URL (.mp4, .webm, or .m3u8).' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Please enter a valid http:// or https:// video URL.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// video streams are supported.' };
  }

  const isHls = parsed.pathname.toLowerCase().includes('.m3u8');
  return { ok: true, url: parsed.toString(), isHls };
}

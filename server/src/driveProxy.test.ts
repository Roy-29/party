import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildUpstreamRangeHeader,
  inspectDriveHtmlResponse,
  isValidDriveFileId,
  parseRangeHeader,
} from './driveProxy.js';

test('isValidDriveFileId accepts valid Drive IDs and rejects invalid inputs', () => {
  assert.equal(isValidDriveFileId('1AbCdEfGhIjKlMnOpQrStUvWxYz123456'), true);
  assert.equal(isValidDriveFileId('bad'), false);
  assert.equal(isValidDriveFileId('../etc/passwd'), false);
});

test('buildUpstreamRangeHeader bounds open-ended and large byte ranges', () => {
  const twoMb = 2 * 1024 * 1024;
  assert.deepEqual(parseRangeHeader('bytes=0-'), { start: 0, end: null });
  assert.equal(buildUpstreamRangeHeader('bytes=0-', twoMb), `bytes=0-${twoMb - 1}`);
  assert.equal(buildUpstreamRangeHeader('bytes=0-1', twoMb), 'bytes=0-1');
  assert.equal(buildUpstreamRangeHeader('bytes=1000-', twoMb), `bytes=1000-${1000 + twoMb - 1}`);
  assert.equal(buildUpstreamRangeHeader(undefined, twoMb), `bytes=0-${twoMb - 1}`);
});

test('inspectDriveHtmlResponse extracts virus-scan confirm form and detects private/quota errors', () => {
  const confirmHtml = `
    <html><body>
      <form id="download-form" action="https://drive.usercontent.google.com/download" method="get">
        <input type="hidden" name="id" value="FILE1234567890">
        <input type="hidden" name="export" value="download">
        <input type="hidden" name="confirm" value="t">
        <input type="hidden" name="uuid" value="abc-def-123">
      </form>
    </body></html>
  `;
  const confirmDiag = inspectDriveHtmlResponse(confirmHtml, 'FILE1234567890');
  assert.equal(confirmDiag.kind, 'confirm-form');
  assert.ok(confirmDiag.confirmUrl?.includes('uuid=abc-def-123'));
  assert.ok(confirmDiag.confirmUrl?.includes('confirm=t'));

  const quotaHtml = '<html><body>Sorry, you can&#39;t view or download this file at this time. Too many users have viewed or downloaded this file recently.</body></html>';
  assert.equal(inspectDriveHtmlResponse(quotaHtml, 'FILE1234567890').kind, 'quota');

  const privateHtml = '<html><body><a href="https://accounts.google.com/ServiceLogin">Sign in</a></body></html>';
  assert.equal(inspectDriveHtmlResponse(privateHtml, 'FILE1234567890').kind, 'private');
});

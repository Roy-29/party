import assert from 'node:assert/strict';
import test from 'node:test';
import { parseGoogleDriveUrl, validateDirectVideoUrl } from './driveParser.js';

test('parses standard /file/d/<ID>/view share URL', () => {
  const res = parseGoogleDriveUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/view?usp=sharing');
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.fileId, '1AbCdEfGhIjKlMnOpQrStUvWxYz123456');
    assert.equal(
      res.streamUrl,
      'https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz123456',
    );
    assert.equal(
      res.embedUrl,
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/preview',
    );
  }
});

test('parses open?id=<ID> and uc?id=<ID> URLs', () => {
  const openRes = parseGoogleDriveUrl('https://drive.google.com/open?id=1XyZ_9876543210-AbCdEf');
  assert.equal(openRes.ok, true);
  if (openRes.ok) {
    assert.equal(openRes.fileId, '1XyZ_9876543210-AbCdEf');
  }

  const ucRes = parseGoogleDriveUrl('https://drive.usercontent.google.com/download?id=1XyZ_9876543210-AbCdEf&export=download');
  assert.equal(ucRes.ok, true);
  if (ucRes.ok) {
    assert.equal(ucRes.fileId, '1XyZ_9876543210-AbCdEf');
  }
});

test('rejects folder URLs and non-Drive URLs with clear guidance', () => {
  const folderRes = parseGoogleDriveUrl('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz123456');
  assert.equal(folderRes.ok, false);

  const nonDrive = parseGoogleDriveUrl('https://example.com/movie.mp4');
  assert.equal(nonDrive.ok, false);
});

test('validates direct video URLs and detects HLS', () => {
  const mp4 = validateDirectVideoUrl('https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4');
  assert.equal(mp4.ok, true);
  if (mp4.ok) assert.equal(mp4.isHls, false);

  const hls = validateDirectVideoUrl('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8');
  assert.equal(hls.ok, true);
  if (hls.ok) assert.equal(hls.isHls, true);

  const bad = validateDirectVideoUrl('ftp://example.com/video.mp4');
  assert.equal(bad.ok, false);
});

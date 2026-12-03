import assert from 'node:assert/strict';
import test from 'node:test';
import { DISCONNECT_GRACE_MS, EMPTY_ROOM_TTL_MS, RoomStore, computeLiveTime, normalizeRoomId } from './roomStore.js';

test('normalizeRoomId strips non-alphanumeric chars and uppercases', () => {
  assert.equal(normalizeRoomId(' ab-c1 23 '), 'ABC123');
});

test('RoomStore enforces two-person capacity and allows reconnect by clientId', () => {
  const store = new RoomStore();
  const created = store.createRoom('Maya', 'client-host', 'sock-1', 1000);
  const roomId = created.roomState.roomId;
  assert.equal(created.role, 'host');
  assert.equal(created.roomState.participants.length, 1);

  const guestJoin = store.joinRoom(roomId, 'Liam', 'client-guest', 'sock-2', 2000);
  assert.equal(guestJoin.ok, true);
  if (guestJoin.ok) {
    assert.equal(guestJoin.role, 'guest');
    assert.equal(guestJoin.roomState.participants.length, 2);
  }

  const thirdJoin = store.joinRoom(roomId, 'Intruder', 'client-3', 'sock-3', 3000);
  assert.equal(thirdJoin.ok, false);

  // Guest disconnects and reconnects with same clientId
  store.markDisconnected('sock-2', 4000);
  const rejoin = store.joinRoom(roomId, 'Liam', 'client-guest', 'sock-2b', 5000);
  assert.equal(rejoin.ok, true);
  if (rejoin.ok) {
    assert.equal(rejoin.reconnected, true);
    assert.equal(rejoin.role, 'guest');
    assert.equal(rejoin.roomState.participants.find((p) => p.clientId === 'client-guest')?.connected, true);
  }
});

test('computeLiveTime extrapolates playback time accurately when playing', () => {
  const live = computeLiveTime(
    {
      isPlaying: true,
      currentTime: 100,
      playbackRate: 1.5,
      updatedAt: 10_000,
    },
    14_000,
  );
  assert.equal(live, 106);

  const paused = computeLiveTime(
    {
      isPlaying: false,
      currentTime: 100,
      playbackRate: 1.5,
      updatedAt: 10_000,
    },
    20_000,
  );
  assert.equal(paused, 100);
});

test('expired disconnected slot frees room and empty rooms are pruned after TTL', () => {
  const store = new RoomStore();
  const created = store.createRoom('Maya', 'c1', 's1', 1000);
  const roomId = created.roomState.roomId;
  store.joinRoom(roomId, 'Liam', 'c2', 's2', 2000);

  store.markDisconnected('s2', 3000);
  const newFriend = store.joinRoom(roomId, 'Noah', 'c3', 's3', 3000 + DISCONNECT_GRACE_MS + 1);
  assert.equal(newFriend.ok, true);

  store.leaveRoom(roomId, 's1', 50_000);
  store.leaveRoom(roomId, 's3', 50_001);
  assert.equal(store.getRoomCount(), 1);
  assert.equal(store.cleanupExpiredRooms(50_001 + EMPTY_ROOM_TTL_MS), 1);
  assert.equal(store.getRoomCount(), 0);
});

test('restoreRoom recreates expired/recycled room with preserved media and live playback', () => {
  const store = new RoomStore();
  const restored = store.restoreRoom(
    'CINE42',
    'Maya',
    'c1',
    's1',
    {
      media: {
        sourceType: 'gdrive',
        playbackMode: 'video',
        fileId: '1AbCdEfGhIjKlMnOpQrStUvWxYz123456',
        updatedBy: 'Maya',
        updatedAt: 1000,
      },
      playback: {
        isPlaying: true,
        currentTime: 60,
        playbackRate: 1,
        updatedAt: 1000,
      },
    },
    6000,
  );
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.equal(restored.roomState.roomId, 'CINE42');
    assert.equal(restored.roomState.playback.currentTime, 65);
    assert.equal(restored.roomState.media?.fileId, '1AbCdEfGhIjKlMnOpQrStUvWxYz123456');
  }

  // Friend joining restored room works seamlessly as guest
  const guest = store.restoreRoom('CINE42', 'Liam', 'c2', 's2', undefined, 7000);
  assert.equal(guest.ok, true);
  if (guest.ok) {
    assert.equal(guest.role, 'guest');
    assert.equal(guest.roomState.participants.length, 2);
  }
});

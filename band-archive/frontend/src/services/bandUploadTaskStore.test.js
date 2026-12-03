import assert from 'node:assert/strict';
import test from 'node:test';
import { bandUploadTaskMessages, persistBandUploadTasks, restoreBandUploadTasks } from './bandUploadTaskStore.js';

const storage = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
};

test('persisted band task restores its immutable origin but never pretends a browser file survived reload', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { localStorage: storage() };
  try {
    persistBandUploadTasks('account', [{ id: 't1', bandId: 11, bandName: '첫 밴드', status: 'uploading', file: { name: 'lost.mp4' } }]);
    const [task] = restoreBandUploadTasks('account');
    assert.equal(task.bandId, 11);
    assert.equal(task.bandName, '첫 밴드');
    assert.equal(task.status, 'failed');
    assert.equal(task.error, bandUploadTaskMessages.restartMessage);
    assert.equal(task.file, undefined);
  } finally { globalThis.window = previousWindow; }
});

test('unscoped legacy persisted tasks are explicitly failed instead of being retargeted to a current band', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { localStorage: storage() };
  try {
    persistBandUploadTasks('account', [{ id: 'legacy', status: 'queued', target: { songId: 7 } }]);
    const [task] = restoreBandUploadTasks('account');
    assert.equal(task.status, 'failed');
    assert.equal(task.legacyUnscoped, true);
    assert.equal(task.error, bandUploadTaskMessages.legacyMessage);
    assert.equal(task.bandId, undefined);
  } finally { globalThis.window = previousWindow; }
});

test('registered browser media can resume processing checks only in its original band and account', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { localStorage: storage() };
  try {
    const registered = { id: 'registered', bandId: 11, progress: 100, status: 'queued', mediaId: 41, target: { bandId: 11, songId: 7 } };
    persistBandUploadTasks('account', [
      registered,
      { ...registered, id: 'wrong-band', target: { bandId: 12, songId: 7 } },
      { ...registered, id: 'no-media', mediaId: null },
    ]);
    const [queued, wrongBand, noMedia] = restoreBandUploadTasks('account');
    assert.equal(queued.status, 'queued');
    assert.equal(queued.mediaId, 41);
    assert.equal(wrongBand.status, 'failed');
    assert.equal(noMedia.status, 'failed');
    assert.deepEqual(restoreBandUploadTasks('another-account'), []);
  } finally { globalThis.window = previousWindow; }
});

test('reload recovers old interrupted records with a server ID and retains registered jobs beyond recent history', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { localStorage: storage() };
  try {
    const registered = { bandId: 11, mediaId: 41, target: { bandId: 11, memberId: 7 } };
    const recent = Array.from({ length: 41 }, (_, index) => ({ id: `done-${index}`, bandId: 11, status: 'completed' }));
    persistBandUploadTasks('account', [
      { ...registered, id: 'older-queued', status: 'queued', checkingProcessing: true },
      ...recent,
      { ...registered, id: 'previously-interrupted', status: 'failed', retryUnavailable: true, error: bandUploadTaskMessages.restartMessage },
      { ...registered, id: 'real-failure', status: 'failed', retryUnavailable: true, error: '업로드 실패' },
    ]);
    const restored = new Map(restoreBandUploadTasks('account').map((task) => [task.id, task]));
    assert.equal(restored.get('older-queued').status, 'queued');
    assert.equal(restored.get('older-queued').checkingProcessing, false);
    assert.equal(restored.has('done-0'), false);
    assert.equal(restored.get('previously-interrupted').status, 'queued');
    assert.equal(restored.get('previously-interrupted').retryUnavailable, false);
    assert.equal(restored.get('previously-interrupted').error, null);
    assert.equal(restored.get('real-failure').status, 'failed');
  } finally { globalThis.window = previousWindow; }
});

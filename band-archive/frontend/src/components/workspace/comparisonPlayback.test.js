import assert from 'node:assert/strict';
import test from 'node:test';
import { comparisonPlayback } from './members/comparisonPlayback.js';

const ranges = [[11, 15], [3, 5]];
function setup(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const youtube = {
    state: -1, time: 0,
    pauseVideo() { this.state = 2; },
    playVideo() { this.state = 1; },
    seekTo(value) { this.time = value; },
    getCurrentTime() { return this.time; },
    getPlayerState() { return this.state; },
  };
  const media = {
    paused: true, currentTime: 0,
    pause() { this.paused = true; },
    async play() { this.paused = false; },
  };
  let state;
  const controller = comparisonPlayback(youtube, media, value => { state = value; });
  t.after(() => controller.dispose());
  return { controller, youtube, media, read: () => state, tick: (ms=50) => t.mock.timers.tick(ms) };
}

test('different A and B values alternate using media clocks even when the original buffers', t => {
  const { controller, youtube, media, read, tick } = setup(t);
  controller.toggle(ranges);
  assert.equal(youtube.time, 11);
  tick();
  youtube.state = 3;
  tick(9000);
  assert.equal(read().active, 0);
  youtube.state = 1;
  youtube.time = 15.02;
  tick();
  assert.equal(youtube.state, 2);
  assert.equal(media.currentTime, 3);
  assert.equal(media.paused, false);
  tick();
  media.currentTime = 5;
  tick();
  assert.equal(read().active, 0);
  assert.equal(media.paused, true);
  assert.equal(youtube.time, 11);
  assert.equal(youtube.state, 1);
});

test('pause, resume, manual playback and reset do not leave a second track playing', t => {
  const { controller, youtube, media, read, tick } = setup(t);
  controller.toggle(ranges);
  tick();
  youtube.time = 12.4;
  controller.toggle(ranges);
  assert.equal(read().resume, 12.4);
  youtube.time = 20;
  controller.toggle(ranges);
  assert.equal(youtube.time, 12.4);
  tick();
  controller.ended(0);
  tick();
  media.currentTime = 4.3;
  controller.toggle(ranges);
  controller.toggle(ranges);
  assert.equal(read().active, 1);
  assert.equal(media.currentTime, 4.3);
  controller.reset();
  tick(20000);
  assert.equal(read().running, false);
  assert.equal(read().resume, null);
  assert.equal(media.paused, true);
  controller.toggle([[1,3], [4,9]]);
  assert.equal(youtube.time, 1);
  media.paused = false;
  controller.manualPlay(1);
  assert.equal(media.paused, true);
});

test('blocked practice audio can be resumed at its own A and stale failures are ignored', async t => {
  const { controller, media, read, tick } = setup(t);
  media.play = async () => { throw new Error('blocked'); };
  controller.toggle(ranges);
  tick();
  controller.ended(0);
  await Promise.resolve();
  assert.match(read().message, /이어 듣기/);
  assert.equal(read().resume, 3);
  controller.toggle(ranges);
  controller.reset();
  await Promise.resolve();
  assert.equal(read().message, '');
});

test('a stalled start stops with a retry hint and disposal prevents further handoffs', t => {
  const { controller, youtube, media, read, tick } = setup(t);
  controller.toggle(ranges);
  youtube.state = 3;
  tick(12100);
  assert.equal(read().running, false);
  assert.match(read().message, /이어 듣기/);
  controller.toggle(ranges);
  tick();
  controller.dispose();
  youtube.time = 17;
  tick();
  assert.equal(media.paused, true);
});

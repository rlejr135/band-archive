import assert from 'node:assert/strict';
import test, { after, afterEach, before } from 'node:test';
import { JSDOM } from 'jsdom';
import { act, cleanup, render } from '@testing-library/react';
import { createElement as h, StrictMode } from 'react';
import { createServer } from 'vite';

const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://practice.test/private' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document });
let vite;
let YouTubePlayer;
before(async () => {
  vite = await createServer({ envDir: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
  ({ YouTubePlayer } = await vite.ssrLoadModule('/src/components/workspace/members/YouTubePlayer.jsx'));
});
afterEach(() => {
  cleanup();
  document.head.querySelectorAll('script').forEach(script => script.remove());
  delete window.YT;
  delete window.onYouTubeIframeAPIReady;
});
after(async () => { await vite?.close(); dom.window.close(); });

const player = props => h(StrictMode, null, h(YouTubePlayer, { videoId: 'YE7VzlLtp-4', ...props }));
const apiScript = 'script[src="https://www.youtube.com/iframe_api"]';

function installApi() {
  const instances = [];
  window.YT = {
    Player: class {
      constructor(frame, { events, host }) {
        Object.assign(this, { frame, events, host });
        instances.push(this);
      }
      destroy() { this.destroyed = true; }
    },
  };
  return instances;
}

test('strict mode mounts share one script and ignore unmounted consumers', async () => {
  let previousCalls = 0;
  window.onYouTubeIframeAPIReady = () => { previousCalls++; };
  const first = render(player());
  const second = render(player());
  assert.equal(document.querySelectorAll(apiScript).length, 1);
  first.unmount();
  const instances = installApi();
  await act(async () => window.onYouTubeIframeAPIReady());
  assert.equal(previousCalls, 1);
  assert.equal(instances.length, 1);
  const { frame, host } = instances[0];
  assert.equal(second.container.querySelector('.yt-compare-player > iframe'), frame);
  assert.equal(host, 'https://www.youtube-nocookie.com');
  const url = new URL(frame.src);
  assert.equal(url.origin, host);
  assert.equal(url.pathname, '/embed/YE7VzlLtp-4');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    controls: '1', playsinline: '1', enablejsapi: '1', origin: 'https://practice.test',
  });
  assert.match(frame.getAttribute('allow'), /autoplay/);
});

test('callback changes preserve the real player and obsolete events are ignored', async () => {
  const instances = installApi();
  const calls = [];
  const view = render(player({ onReady: () => calls.push('old') }));
  await act(async () => {});
  view.rerender(player({
    onReady: target => calls.push(target),
    onPlaying: () => calls.push('playing'),
    onPaused: () => calls.push('paused'),
    onEnded: () => calls.push('ended'),
    onError: message => calls.push(message),
  }));
  await act(async () => {});
  assert.equal(instances.length, 1);
  const [original] = instances;
  original.events.onReady({ target: original });
  for (const data of [1, 3, 2, 0]) original.events.onStateChange({ data });
  view.rerender(player({ videoId: 'abcdefghijk', onError: message => calls.push(message) }));
  await act(async () => {});
  assert.equal(original.destroyed, true);
  original.events.onError({ data: 101 });
  assert.deepEqual(calls, [original, 'playing', 'paused', 'ended']);
  instances[1].events.onError({ data: 150 });
  assert.match(calls.at(-1), /다른 사이트/);
  view.unmount();
  assert.equal(instances[1].destroyed, true);
});

test('invalid input cannot start a script or supply an iframe URL', async () => {
  const errors = [];
  const view = render(player({ videoId: 'YE7VzlLtp-4?autoplay=1', onError: message => errors.push(message) }));
  await act(async () => {});
  assert.equal(errors.length, 1);
  assert.equal(document.querySelector(apiScript), null);
  assert.equal(view.container.querySelector('iframe'), null);
});

test('a failed script can be retried and a stalled player cannot report late readiness', async t => {
  const errors = [];
  const props = { onError: message => errors.push(message), onReady: () => errors.push('late') };
  const view = render(player(props));
  const script = document.querySelector(apiScript);
  await act(async () => script.dispatchEvent(new window.Event('error')));
  assert.equal(errors.length, 1);
  assert.equal(script.isConnected, false);
  let expire;
  t.mock.method(window, 'setTimeout', callback => { expire = callback; return 1; });
  view.rerender(player({ ...props, key: 'retry' }));
  assert.ok(document.querySelector(apiScript));
  await act(async () => expire());
  assert.equal(errors.length, 2);
  assert.equal(document.querySelector(apiScript), null);
  const instances = installApi();
  view.rerender(player({ ...props, key: 'again' }));
  await act(async () => {});
  expire();
  instances[0].events.onReady({ target: instances[0] });
  assert.equal(errors.length, 3);
  assert.match(errors[2], /다시 시도/);
});

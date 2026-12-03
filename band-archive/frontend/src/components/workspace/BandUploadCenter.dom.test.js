import assert from 'node:assert/strict';
import test, { after, afterEach } from 'node:test';
import { JSDOM } from 'jsdom';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useContext, useEffect } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { createServer } from 'vite';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, requestAnimationFrame: (callback) => setTimeout(callback, 0) });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
dom.window.HTMLElement.prototype.attachEvent = () => {};
dom.window.HTMLElement.prototype.detachEvent = () => {};

let vite; let upload; let uploadContext; let authContext;
const load = async () => {
  if (upload) return;
  vite = await createServer({ envDir: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
  upload = await vite.ssrLoadModule('/src/components/common/UploadCenter.jsx');
  uploadContext = await vite.ssrLoadModule('/src/context/UploadContext.jsx');
  authContext = await vite.ssrLoadModule('/src/context/AuthContext.jsx');
};
after(async () => { await vite?.close(); dom.window.close(); });
afterEach(() => cleanup());

test('UploadCenter labels a completed task with its immutable origin band and opens that band after a switch', async () => {
  await load();
  const task = {
    id: 'band-a-task', name: 'practice.mp4', bandId: 41, bandName: '첫 밴드', bandSlug: 'first-band',
    target: { bandId: 41, songId: 7 }, targetLabel: '곡 #7', status: 'completed', mediaId: 99,
  };
  const context = { tasks: [task], cancel: () => {}, retryTask: async () => {}, clearHistory: () => {} };
  const Location = () => { const location = useLocation(); return createElement('output', { 'data-testid': 'location' }, location.pathname + location.search); };
  const view = render(createElement(MemoryRouter, { initialEntries: ['/bands/second-band/songs'] },
    createElement(uploadContext.UploadContext.Provider, { value: context }, createElement(upload.default), createElement(Location)),
  ));
  await userEvent.click(view.getByRole('button', { name: /업로드함/ }));
  await view.findByText('첫 밴드 · 곡 #7');
  await act(async () => { await userEvent.click(view.getByRole('button', { name: '대상 열기' })); });
  await waitFor(() => assert.equal(view.getByTestId('location').textContent, '/bands/first-band/songs?song=7'));
});

test('UploadCenter disables target navigation when immutable origin or target data is invalid', async () => {
  await load();
  for (const data of [{ target: { songId: 7 } }, { bandSlug: 'first', target: { songId: 0 } }, { bandSlug: 'first', target: { memberId: 'bad' } }, { bandSlug: 'first', target: {} }]) {
    const task = { id: 'invalid', status: 'completed', mediaId: 99, name: 'invalid.mp4', ...data };
    const view = render(createElement(MemoryRouter, { initialEntries: ['/bands/selected/songs'] }, createElement(uploadContext.UploadContext.Provider, { value: { tasks: [task] } }, createElement(upload.default))));
    await userEvent.click(view.getByRole('button', { name: /업로드함/ }));
    assert.equal(view.getByRole('button', { name: '대상 열기' }).disabled, true);
    view.unmount();
  }
});

test('UploadCenter does not offer a band task the unscoped legacy audio retry route', async () => {
  await load();
  const task = {
    id: 'band-retry', name: 'practice.mp3', bandId: 41, bandName: '첫 밴드', bandSlug: 'first-band',
    target: { bandId: 41, songId: 7 }, targetLabel: '곡 #7', status: 'processing_failed', mediaId: 99,
    retryUnavailable: true, error: '밴드 범위 API를 지원하지 않습니다.',
  };
  const context = { tasks: [task], cancel: () => {}, retryTask: async () => assert.fail('retry must not be offered'), clearHistory: () => {} };
  const view = render(createElement(MemoryRouter, null,
    createElement(uploadContext.UploadContext.Provider, { value: context }, createElement(upload.default)),
  ));
  await userEvent.click(view.getByRole('button', { name: /업로드함/ }));
  await view.findByText('밴드 범위 API를 지원하지 않습니다.');
  assert.equal(view.queryByRole('button', { name: '재시도' }), null);
});

test('a refreshed upload center checks registered media in its original band and finishes without reuploading', async () => {
  await load();
  const originalFetch = globalThis.fetch;
  const key = 'band-archive.upload-tasks.v2:restore-user';
  window.localStorage.setItem(key, JSON.stringify([{
    id: 'registered', name: 'restored.mp4', bandId: 41, bandName: '첫 밴드', bandSlug: 'first-band',
    target: { bandId: 41, songId: 7 }, targetLabel: '곡 #7', status: 'queued', mediaId: 99, progress: 100,
  }, {
    id: 'interrupted', name: 'interrupted.mp4', bandId: 41, target: { bandId: 41, songId: 7 }, status: 'uploading',
  }]));
  const calls = [];
  let finish = false;
  globalThis.fetch = async (url, options) => {
    calls.push([new URL(url).pathname, options.method || 'GET', options.headers.Authorization]);
    return Response.json({ processing: { id: 99, status: finish ? 'completed' : 'queued' } });
  };
  try {
    const auth = { user: { id: 'restore-user' }, getAccessToken: async () => 'mock-token' };
    const view = render(createElement(MemoryRouter, { initialEntries: ['/bands/second-band/songs'] },
      createElement(authContext.AuthContext.Provider, { value: auth },
        createElement(uploadContext.UploadProvider, null, createElement(upload.default))),
    ));
    await userEvent.click(view.getByRole('button', { name: /업로드함/ }));
    await view.findByText('업로드 완료 · 음원 추출 대기');
    await view.findByText(/이전 업로드 파일을 복원할 수 없습니다/);
    const check = view.getByRole('button', { name: '상태 다시 확인' });
    await waitFor(() => assert.ok(calls.length && !check.disabled));
    assert.equal(view.queryByRole('button', { name: '취소', exact: true }) === null, true);
    finish = true;
    await userEvent.click(check);
    await view.findByText('완료', { exact: true });
    assert.equal(view.queryByRole('button', { name: '상태 다시 확인' }) === null, true);
    assert.ok(calls.length >= 2);
    for (const call of calls) assert.deepEqual(call, ['/api/v2/bands/41/media/99/processing', 'GET', 'Bearer mock-token']);
    view.unmount();
  } finally {
    globalThis.fetch = originalFetch;
    window.localStorage.removeItem(key);
  }
});

test('changing accounts aborts a restored personal recording check and discards its late reply', async () => {
  await load();
  const originalFetch = globalThis.fetch;
  const keys = ['first-account', 'second-account'].map((id) => `band-archive.upload-tasks.v2:${id}`);
  window.localStorage.setItem(keys[0], JSON.stringify([{
    id: 'registered-log', name: 'first-only.mp4', bandId: 41, mediaId: 98,
    target: { bandId: 41, memberId: 7 }, status: 'processing', progress: 100,
  }]));
  const calls = [];
  let reply;
  globalThis.fetch = (url, options) => {
    calls.push({ path: new URL(url).pathname, signal: options.signal });
    return new Promise((resolve) => { reply = resolve; });
  };
  const providers = (id) => createElement(MemoryRouter, null,
    createElement(authContext.AuthContext.Provider, { value: { user: { id }, getAccessToken: async () => id } },
      createElement(uploadContext.UploadProvider, null, createElement(upload.default))),
  );
  try {
    const view = render(providers('first-account'));
    await waitFor(() => assert.equal(calls.length, 1));
    assert.equal(calls[0].path, '/api/v2/bands/41/personal-logs/98/processing');
    view.rerender(providers('second-account'));
    assert.equal(calls[0].signal.aborted, true);
    await act(async () => { reply(Response.json({ processing: { id: 98, status: 'completed' } })); });
    await userEvent.click(view.getByRole('button', { name: /업로드함/ }));
    await view.findByText('진행하거나 최근 완료된 업로드가 없습니다.');
    assert.equal(calls.length, 1);
    view.unmount();
  } finally {
    globalThis.fetch = originalFetch;
    keys.forEach((key) => window.localStorage.removeItem(key));
  }
});

test('the next file transfers while the first registered video is still waiting for audio extraction', async () => {
  await load();
  const originalFetch = globalThis.fetch;
  const originalXHR = globalThis.XMLHttpRequest;
  const key = 'band-archive.upload-tasks.v2:live-user';
  const requests = [];
  const checks = [];
  let nextSession = 0;
  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    requests.push(path);
    if (path.endsWith('/initiate')) {
      nextSession += 1;
      return Response.json({ session_id: String(nextSession), upload_capability_token: 'mock', upload_url: 'https://storage.invalid/direct' });
    }
    if (path.endsWith('/1/complete')) return Response.json({ media: { id: 99, transcoding_status: 'queued' } });
    if (path.endsWith('/2/complete')) return Response.json({ media: { id: 100, transcoding_status: 'not_required' } });
    if (path.endsWith('/99/processing')) {
      checks.push(options.signal);
      return Response.json({ processing: { id: 99, status: 'queued' } });
    }
    throw new Error(`Unexpected mock request: ${path}`);
  };
  globalThis.XMLHttpRequest = class {
    upload = {};
    status = 200;
    open() {}
    setRequestHeader() {}
    getResponseHeader() { return null; }
    send(file) {
      this.upload.onprogress({ lengthComputable: true, loaded: file.size });
      this.onload();
    }
  };
  let queue;
  const ExposeQueue = () => {
    const context = useContext(uploadContext.UploadContext);
    useEffect(() => { queue = context; }, [context]);
    return createElement(upload.default);
  };
  try {
    const auth = { user: { id: 'live-user' }, getAccessToken: async () => 'mock-token' };
    const view = render(createElement(MemoryRouter, null,
      createElement(authContext.AuthContext.Provider, { value: auth },
        createElement(uploadContext.UploadProvider, null, createElement(ExposeQueue))),
    ));
    const band = { id: 41, slug: 'first-band' };
    const items = ['video.mp4', 'audio.m4a'].map((name, index) => ({
      id: name, options: { key: name, file: new window.File(['mock file'], name, { type: index === 0 ? 'video/mp4' : 'audio/mp4' }), band, songId: 7 },
    }));
    let results;
    await act(async () => { results = await queue.uploadBatch({ items }); });
    assert.deepEqual(results.map((entry) => entry.media?.id), [99, 100]);
    await userEvent.click(view.getByRole('button', { name: /업로드함/ }));
    await view.findByText('업로드 완료 · 음원 추출 대기');
    await view.findByText('완료', { exact: true });
    await waitFor(() => assert.ok(checks.length > 0));
    assert.ok(requests.includes('/api/v2/bands/41/uploads/direct/2/complete'));
    view.unmount();
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.XMLHttpRequest = originalXHR;
    window.localStorage.removeItem(key);
  }
});

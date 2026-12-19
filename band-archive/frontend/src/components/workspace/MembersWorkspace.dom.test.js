import assert from 'node:assert/strict';
import test, { after, afterEach } from 'node:test';
import { JSDOM } from 'jsdom';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { createServer } from 'vite';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
dom.window.HTMLElement.prototype.attachEvent = () => {};
dom.window.HTMLElement.prototype.detachEvent = () => {};
let vite; let shell; let detail; let playback; let context; let auth; let bands;
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const response = (payload) => ({ ok: true, status: 200, json: async () => payload });
const authValue = { user: { id: 'account-a' }, getAccessToken: async () => 'token', refreshSession: async () => 'token' };
const band = { id: 41, slug: 'alpha', name: 'Alpha', permissions: { can_view_roster: true }, membership: { role: 'member', status: 'active' } };
const load = async () => {
  if (vite) return;
  vite = await createServer({ envDir: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
  shell = await vite.ssrLoadModule('/src/components/workspace/BandWorkspace.jsx');
  detail = await vite.ssrLoadModule('/src/components/workspace/members/MemberDetailWorkspace.jsx');
  playback = await vite.ssrLoadModule('/src/components/workspace/members/PersonalLogPlayback.jsx');
  context = await vite.ssrLoadModule('/src/components/workspace/WorkspaceContext.jsx');
  auth = await vite.ssrLoadModule('/src/context/AuthContext.jsx');
  bands = await vite.ssrLoadModule('/src/context/BandContext.jsx');
};
afterEach(() => cleanup());
after(async () => { await vite?.close(); dom.window.close(); });

const Controls = () => {
  const navigate = useNavigate();
  return h('div', null,
    h('button', { onClick: () => navigate('/bands/alpha/members/2') }, 'select member'),
    h('button', { onClick: () => navigate('/bands/beta/members/1') }, 'select band'));
};
const App = ({ account = authValue, revision = 0 }) => h(auth.AuthContext.Provider, { value: account },
  h(bands.BandContext.Provider, { value: { activeBands: [], membershipRevisions: { alpha: revision } } },
    h(MemoryRouter, { initialEntries: ['/bands/alpha/members/1'] }, h(Controls),
      h(Routes, null, h(Route, { path: '/bands/:bandSlug', element: h(shell.BandWorkspaceRoute) },
        h(Route, { path: 'members/:memberId', element: h(detail.MemberDetailWorkspace) }))))));

for (const boundary of ['member', 'band', 'account', 'membership']) {
  test(`member detail drops late profile and logs after ${boundary} changes`, async () => {
    await load(); const previousFetch = globalThis.fetch;
    const oldProfile = deferred(); const oldLogs = deferred(); const signals = []; let hold = true;
    globalThis.fetch = async (url, options = {}) => {
      const path = String(url);
      if (path.includes('/by-slug/')) return response({ band: path.includes('/beta') ? { ...band, id: 42, slug: 'beta' } : band });
      if (path.includes('/members/1') && hold) {
        signals.push(options.signal);
        return path.includes('/logs?') ? oldLogs.promise : oldProfile.promise;
      }
      if (path.includes('/logs?')) return response({ logs: [{ id: 22, title: 'Fresh log', playback: {} }], pagination: { has_more: false } });
      if (/\/members\/\d+$/.test(path)) return response({ member: { id: 2, name: 'Fresh member', is_self: false } });
      throw new Error(`Unexpected request: ${path}`);
    };
    try {
      const view = render(h(App));
      await waitFor(() => assert.equal(signals.length, 2));
      hold = false;
      if (boundary === 'member' || boundary === 'band') fireEvent.click(view.getByRole('button', { name: `select ${boundary}` }));
      else view.rerender(h(App, boundary === 'account' ? { account: { ...authValue, user: { id: 'account-b' } } } : { revision: 1 }));
      await view.findByText('Fresh member'); await view.findByText('Fresh log');
      assert.ok(signals.every((signal) => signal.aborted));
      await act(async () => { oldProfile.resolve(response({ member: { id: 1, name: 'Obsolete member' } })); oldLogs.resolve(response({ logs: [{ id: 11, title: 'Obsolete log' }], pagination: { has_more: false } })); });
      assert.equal(view.queryByText('Obsolete member'), null); assert.equal(view.queryByText('Obsolete log'), null);
      assert.ok(view.getByText('Fresh member'));
    } finally { globalThis.fetch = previousFetch; }
  });
}

test('personal processing aborts prior selection and unmount and ignores reverse responses', async () => {
  await load(); const first = deferred(); const second = deferred(); const pendingUnmount = deferred(); const signals = [];
  const api = { requestJson: (path, options) => { signals.push(options.signal); return path.includes('/11/') ? first.promise : path.includes('/12/') ? second.promise : pendingUnmount.promise; } };
  const app = (id) => h(auth.AuthContext.Provider, { value: authValue }, h(context.WorkspaceContext.Provider, { value: { band, api, workspaceKey: 'alpha:account-a' } }, h(playback.PersonalLogPlayback, { log: { id, title: 'Selected log', file_type: 'audio', playback: {} }, workspaceKey: 'alpha:account-a', onRefresh: () => {}, onDeleted: () => {} })));
  const view = render(app(11)); await waitFor(() => assert.equal(signals.length, 1));
  view.rerender(app(12)); await waitFor(() => assert.equal(signals.length, 2)); assert.equal(signals[0].aborted, true);
  await act(async () => second.resolve({ processing: { status: 'completed' } }));
  await view.findByText('처리 상태: completed');
  await act(async () => first.resolve({ processing: { status: 'failed' } }));
  assert.equal(view.queryByText(/처리에 실패했습니다/), null);
  view.rerender(app(13)); await waitFor(() => assert.equal(signals.length, 3));
  assert.equal(signals[1].aborted, true);
  view.unmount(); assert.equal(signals[2].aborted, true);
  await act(async () => pendingUnmount.resolve({ processing: { status: 'failed' } }));
  assert.equal(view.container.textContent, '');
});

test('personal log URL refresh replaces the selected ID source and preserves pagination then dedupes appended rows', async () => {
  await load(); const previousFetch = globalThis.fetch; let reads = 0;
  globalThis.fetch = async (url) => {
    const path = String(url);
    if (path.includes('/by-slug/')) return response({ band });
    if (path.endsWith('/members/1')) return response({ member: { id: 1, name: 'Current member' } });
    if (path.includes('/logs?')) {
      if (path.includes('offset=20')) return response({ logs: [{ id: 11, title: 'First log', file_type: 'audio', playback: {} }, { id: 12, title: 'Second log', playback: {} }], pagination: { has_more: false } });
      reads += 1;
      return response({ logs: [{ id: 11, title: 'First log', file_type: 'audio', playback: { audio_url: `https://media.invalid/source-${reads}.m4a` } }], pagination: { has_more: true, next_offset: 20 } });
    }
    if (path.includes('/processing')) return response({ processing: { status: 'completed' } });
    throw new Error(`Unexpected request: ${path}`);
  };
  try {
    const view = render(h(App)); await view.findByText('First log'); fireEvent.click(view.getByText('First log'));
    await waitFor(() => assert.equal(view.container.querySelector('audio')?.getAttribute('src'), 'https://media.invalid/source-1.m4a'));
    assert.equal(view.getByRole('combobox', { name: '재생 속도' }).options.length, 4);
    assert.equal(view.getByRole('button', { name: 'A-B 구간 반복' }) !== null, true);
    fireEvent.error(view.container.querySelector('audio'));
    await waitFor(() => assert.equal(view.container.querySelector('audio')?.getAttribute('src'), 'https://media.invalid/source-2.m4a'));
    fireEvent.error(view.container.querySelector('audio')); assert.equal(reads, 2);
    fireEvent.click(view.getByRole('button', { name: '기록 더 불러오기' })); await view.findByText('Second log');
    assert.equal(view.container.querySelectorAll('.workspace-list li').length, 2);
    assert.ok(view.container.querySelector('.workspace-row.selected'));
  } finally { globalThis.fetch = previousFetch; }
});

test('comparison reads only the current band songs on demand, handles pagination and removes the embed on close', async t => {
  await load();
  const dialogs = dom.window.HTMLDialogElement.prototype;
  dialogs.showModal = function () { this.open = true; };
  dialogs.close = function () { this.open = false; };
  t.after(() => { delete dialogs.showModal; delete dialogs.close; });
  const requests = [];
  const api = { requestJson: async path => {
    requests.push(path);
    if (path.endsWith('/processing')) return {};
    if (path.includes('offset=20')) return { songs: [{ id: 5, title: 'Original', link: 'https://youtu.be/M7lc1UVf-VE?si=unused' }] };
    return { songs: [{ id: 1, title: 'Unsafe', link: 'https://youtube.com.example/watch?v=M7lc1UVf-VE' }],
      pagination: { has_more: true, next_offset: 20 } };
  } };
  const log = { id: 17, title: 'Take', file_type: 'audio', playback: { audio_url: 'https://media.invalid/take.m4a' } };
  window.YT = { Player: class { destroy() {} } };
  t.after(() => { delete window.YT; });
  const view = render(h(auth.AuthContext.Provider, { value: authValue },
    h(context.WorkspaceContext.Provider, { value: { band, api, workspaceKey: 'alpha' } },
      h(playback.PersonalLogPlayback, { log, workspaceKey: 'alpha:1' }))));
  assert.equal(requests.length, 1);
  fireEvent.click(view.getByRole('button', { name: '원곡과 비교' }));
  await view.findByRole('option', { name: /Unsafe/ });
  assert.match(requests[1], /bands\/41\/songs\?/);
  const select = view.getByRole('combobox', { name: '밴드 곡' });
  fireEvent.change(select, { target: { value: '1' } });
  assert.match(view.getByRole('status').textContent, /링크가 없습니다/);
  assert.equal(view.container.querySelector('iframe'), null);
  fireEvent.click(view.getByRole('button', { name: '곡 더 보기' }));
  await view.findByRole('option', { name: /Original/ });
  fireEvent.change(select, { target: { value: '5' } });
  const frame = await view.findByTitle('YouTube 원곡');
  assert.match(frame.src, /^https:\/\/www\.youtube-nocookie\.com\/embed\/M7lc1UVf-VE\?/);
  assert.ok(!frame.src.includes('unused'));
  assert.equal(view.container.querySelectorAll('audio').length, 1);
  fireEvent.click(view.getByRole('button', { name: '닫기' }));
  assert.equal(frame.isConnected, false);
  assert.ok(view.getByRole('button', { name: 'A-B 구간 반복' }));
});

test('completed personal video processing refreshes the parent playback page once without treating status as a source', async () => {
  await load(); let refreshes = 0; const requests = [];
  const api = { requestJson: async (path) => { requests.push(path); return { processing: { status: 'completed', audio_url: 'https://media.invalid/status-is-not-playback.m4a' } }; } };
  const log = { id: 17, title: 'Completed practice', file_type: 'video', playback: { video_url: 'https://media.invalid/video.mp4' } };
  const app = (content) => h(auth.AuthContext.Provider, { value: authValue }, h(context.WorkspaceContext.Provider, { value: { band, api, workspaceKey: 'alpha:account-a' } }, h(playback.PersonalLogPlayback, { log: content, workspaceKey: 'alpha:account-a:member-1', onRefresh: () => { refreshes += 1; }, onDeleted: () => {} })));
  const view = render(app(log));
  await waitFor(() => assert.equal(refreshes, 1));
  assert.equal(view.queryByRole('button', { name: '음원만 듣기' }) === null, true);
  assert.equal(view.container.querySelector('audio') === null, true);
  view.rerender(app({ ...log, playback: { ...log.playback, audio_url: 'https://media.invalid/fresh-audio.m4a' } }));
  fireEvent.click(view.getByRole('button', { name: '음원만 듣기' }));
  assert.equal(view.container.querySelector('audio')?.getAttribute('src'), 'https://media.invalid/fresh-audio.m4a');
  assert.equal(requests.length, 1); assert.match(requests[0], /\/api\/v2\/bands\/\d+\/personal-logs\/17\/processing$/);
  assert.equal(refreshes, 1);
});

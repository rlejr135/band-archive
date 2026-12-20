import assert from 'node:assert/strict';
import test, { after, afterEach } from 'node:test';
import { JSDOM } from 'jsdom';
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement as h, StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import { createUploadCompletionStore } from '../../services/uploadCompletionStore.js';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
dom.window.HTMLElement.prototype.attachEvent = () => {};
dom.window.HTMLElement.prototype.detachEvent = () => {};
let vite; let context; let auth; let song; let rehearsal;
const load = async () => {
  if (vite) return;
  vite = await createServer({ envDir: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
  context = await vite.ssrLoadModule('/src/components/workspace/WorkspaceContext.jsx');
  auth = await vite.ssrLoadModule('/src/context/AuthContext.jsx');
  song = (await vite.ssrLoadModule('/src/components/workspace/songs/SongDetail.jsx')).SongDetail;
  rehearsal = (await vite.ssrLoadModule('/src/components/workspace/rehearsals/RehearsalDetail.jsx')).RehearsalDetail;
};
afterEach(() => cleanup());
after(async () => { await vite?.close(); dom.window.close(); });

const deferred = () => {
  let resolve; let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const band = { id: 41, slug: 'alpha', name: 'Alpha', membership: { role: 'member', status: 'active' } };
const account = { user: { id: 'account-a' }, getAccessToken: async () => 'synthetic-token', refreshSession: async () => 'synthetic-token' };
const item = (id) => ({ id, title: `Resource ${id}`, artist: 'Artist', date: '2026-10-31', songs: [], can_delete: false });
const media = (id, name, extra = {}) => ({ id, display_name: name, file_type: 'video', playback: { video_url: `https://media.invalid/${id}.mp4` }, can_delete: false, ...extra });
const page = (rows, more = false) => ({ media: rows, pagination: { has_more: more, next_offset: more ? 20 : null } });
const makeApi = (read, mutate = async () => ({})) => {
  const calls = [];
  const api = { requestJson: async (path, options = {}) => {
    if (options.method) return mutate(path, options);
    const url = new URL(path, 'http://localhost');
    const match = url.pathname.match(/\/bands\/(\d+)\/(songs|rehearsals)\/(\d+)\/media$/);
    if (!match) {
      assert.match(path, /\/media\/\d+\/comments\?/);
      return { comments: [], pagination: { has_more: false } };
    }
    const call = { bandId: Number(match[1]), resourceId: Number(match[3]), offset: Number(url.searchParams.get('offset')), signal: options.signal, options };
    calls.push(call);
    return read(call, calls);
  } };
  return { api, calls };
};
const detail = (kind, api, id = 1, value = {}, strict = false, metadata = {}) => {
  const child = h(auth.AuthContext.Provider, { value: account },
    h(context.WorkspaceContext.Provider, { value: { band, api, workspaceKey: 'alpha:account-a', ...value } },
      h(kind === 'song' ? song : rehearsal, { item: { ...item(id), ...metadata }, onEdit: () => {}, onDeleted: () => {} })));
  return strict ? h(StrictMode, null, child) : child;
};
const visible = (view, label) => view.queryByText(label, { exact: true }) !== null;
const more = (view) => fireEvent.click(view.getByRole('button', { name: '미디어 더 불러오기', exact: true }));

test('song tracks link only to their visible rehearsal or live date', async () => {
  await load();
  const { api } = makeApi(() => page([
    media(1, 'First', { rehearsal_id: 17, rehearsal_date: '2026-12-12', rehearsal_type: 'REGULAR' }),
    media(2, 'Second', { rehearsal_id: 18, rehearsal_date: '2026-12-05', rehearsal_type: 'LIVE' }),
    media(3, 'Hidden', { rehearsal_id: 19, rehearsal_date: null }),
    media(4, 'Unlinked'),
  ]));
  const view = render(h(MemoryRouter, null, detail('song', api)));
  await view.findByText('Unlinked');
  assert.equal(view.getAllByText('합주 미연결').length, 1);
  assert.equal(view.queryByLabelText('미디어 더보기'), null);
  assert.deepEqual(view.getAllByRole('link').map(link => [link.textContent, link.getAttribute('href')]), [
    ['2026.12.12합주', '/bands/alpha/rehearsals?rehearsal=17'],
    ['2026.12.05공연', '/bands/alpha/rehearsals?rehearsal=18'],
  ]);
});

test('song media keeps its date on conflict and refreshes the saved rehearsal link', async () => {
  await load();
  const track = media(3, 'Third', { song_id: 1, can_change_rehearsal: true });
  const writes = [];
  const { api, calls } = makeApi(() => page([{ ...track }]), (path, options) => {
    writes.push([path, options.method, JSON.parse(options.body)]);
    if (writes.length === 1) throw Object.assign(new Error('private'), { status: 409 });
    Object.assign(track, { rehearsal_id: 17, rehearsal_date: '2026-12-12', rehearsal_type: 'REGULAR' });
    return { ...track, media_id: track.id };
  });
  const view = render(h(MemoryRouter, null, detail('song', api, 1, {}, false, {
    rehearsals: [{ id: 17, date: '2026-12-12', title: 'Practice' }],
  })));
  fireEvent.click(await view.findByRole('button', { name: '미디어 더보기' }));
  const save = view.getByRole('button', { name: '합주 연결 저장' });
  assert.equal(save.disabled, true);
  fireEvent.change(view.getByLabelText('합주 날짜'), { target: { value: '17' } });
  fireEvent.click(save);
  await view.findByText(/연결을 변경할 수 없습니다/);
  assert.equal(visible(view, '합주 미연결'), true);
  fireEvent.click(save);
  const link = await view.findByRole('link');
  assert.equal(link.getAttribute('href'), '/bands/alpha/rehearsals?rehearsal=17');
  assert.equal(visible(view, '합주 미연결'), false);
  assert.deepEqual(writes[1], ['/api/v2/bands/41/media/3/rehearsal', 'PATCH', { rehearsal_id: 17 }]);
  assert.equal(calls.length, 2);
});

test('rehearsal cards identify linked songs and share the compact player and permission menus', async () => {
  await load();
  const { api } = makeApi(() => page([
    media(1, 'Take 1', { song_id: 7, can_delete: true }),
    media(2, 'Take 2', { song_id: 9 }),
  ]));
  const view = render(detail('rehearsal', api, 1, {}, false, {
    songs: [{ id: 7, title: 'Orbit' }], can_delete: true,
  }));
  const first = (await view.findByText('Take 1')).closest('.song-track');
  const second = view.getByText('Take 2').closest('.song-track');
  assert.ok(within(first).getByText('Orbit'));
  assert.equal(within(second).queryByText('Orbit') === null, true);
  assert.equal(view.getAllByRole('button', { name: '댓글' }).length, 2);
  assert.equal(view.getAllByRole('button', { name: '미디어 더보기' }).length, 1);
  fireEvent.click(view.getByRole('button', { name: '합주 더보기' }));
  assert.ok(view.getByRole('button', { name: '삭제' }));
});

for (const kind of ['song', 'rehearsal']) {
  test(`${kind} detail resets player and comment draft across resources even when media ids match`, async () => {
    await load(); const user = userEvent.setup({ document: dom.window.document });
    const { api, calls } = makeApi(({ resourceId }) => page([media(42, `Shared media in resource ${resourceId}`, {
      playback: { video_url: 'https://media.invalid/shared.mp4', audio_url: 'https://media.invalid/shared.m4a' },
    })]));
    const view = render(detail(kind, api)); await view.findByText('Shared media in resource 1', { exact: true });
    assert.equal(view.getByRole('combobox', { name: '재생 속도' }).options.length, 4);
    assert.equal(view.getByRole('button', { name: '5초 뒤로 이동' }) !== null, true);
    assert.equal(view.getByRole('button', { name: 'A-B 구간 반복' }) !== null, true);
    fireEvent.click(view.getByRole('button', { name: '음원만 듣기', exact: true }));
    await user.click(view.getByRole('button', { name: '댓글' }));
    await user.type(view.getByRole('textbox', { name: '댓글 내용' }), 'Resource one private draft');
    fireEvent.error(view.container.querySelector('audio'));
    await waitFor(() => assert.equal(calls.length, 2));
    await view.findByText('미디어를 재생할 수 없습니다.');
    assert.equal(view.getByRole('textbox', { name: '댓글 내용' }).value, 'Resource one private draft');
    view.rerender(detail(kind, api, 2)); await view.findByText('Shared media in resource 2', { exact: true });
    assert.equal(view.container.querySelector('video') !== null, true);
    assert.equal(view.container.querySelector('audio') === null, true);
    assert.equal(view.queryByText('미디어를 재생할 수 없습니다.') === null, true);
    await user.click(view.getByRole('button', { name: '댓글' }));
    assert.equal(view.getByRole('textbox', { name: '댓글 내용' }).value, '');
  });

  test(`${kind} detail retains pages and player draft state for same-id metadata edits without refetch or stale-budget reset`, async () => {
    await load(); const user = userEvent.setup({ document: dom.window.document });
    const { api, calls } = makeApi(({ offset }) => page([media(offset ? 12 : 11, offset ? 'Retained later page' : 'Retained first page', {
      playback: { video_url: 'https://media.invalid/retained.mp4', audio_url: 'https://media.invalid/retained.m4a' },
    })], !offset));
    const view = render(detail(kind, api)); await view.findByText('Retained first page', { exact: true }); more(view);
    await view.findByText('Retained later page', { exact: true });
    const first = view.getByText('Retained first page', { exact: true }).closest('.workspace-media');
    fireEvent.click(within(first).getByRole('button', { name: '음원만 듣기' }));
    await user.click(within(first).getByRole('button', { name: '댓글' }));
    await user.type(first.querySelector('textarea'), 'Retained comment draft');
    fireEvent.error(first.querySelector('audio'));
    await waitFor(() => assert.equal(calls.length, 3));
    await view.findByText('미디어를 재생할 수 없습니다.');
    assert.equal(view.queryByRole('button', { name: '미디어 더 불러오기' }) === null, true);
    view.rerender(detail(kind, api, 1, {}, false, { title: 'Edited title', memo: 'Edited metadata only' }));
    await view.findByRole('heading', { name: 'Edited title', exact: true });
    const retained = view.getByText('Retained first page', { exact: true }).closest('.workspace-media');
    assert.equal(visible(view, 'Retained later page'), true);
    assert.equal(retained.querySelector('audio') !== null, true);
    assert.equal(retained.querySelector('textarea').value, 'Retained comment draft');
    assert.equal(view.queryByText('미디어를 재생할 수 없습니다.') !== null, true);
    assert.equal(calls.length, 3);
    fireEvent.error(retained.querySelector('audio')); await act(async () => {});
    assert.equal(calls.length, 3);
    fireEvent.click(within(retained).getByRole('button', { name: '재생 정보 새로고침' }));
    await waitFor(() => assert.deepEqual(calls.map(({ offset }) => offset), [0, 20, 0, 0]));
    assert.equal(visible(view, 'Retained later page'), true);
  });

  for (const phase of ['while replacement is pending', 'after replacement resolves']) {
    test(`${kind} detail clears previous resource pages ${phase}`, async () => {
      await load(); const next = deferred();
      const { api, calls } = makeApi(({ resourceId, offset }) => resourceId === 2 ? next.promise : page([media(offset ? 12 : 11, offset ? 'Previous later page' : 'Previous first page')], !offset));
      const view = render(detail(kind, api));
      await view.findByText('Previous first page', { exact: true }); more(view);
      await view.findByText('Previous later page', { exact: true });
      view.rerender(detail(kind, api, 2));
      await waitFor(() => assert.equal(calls.at(-1).resourceId, 2));
      if (phase === 'after replacement resolves') {
        await act(async () => next.resolve(page([media(21, 'Current resource')])));
        await view.findByText('Current resource', { exact: true });
      }
      assert.equal(visible(view, 'Previous first page'), false);
      assert.equal(visible(view, 'Previous later page'), false);
      if (phase === 'while replacement is pending') await act(async () => next.resolve(page([media(21, 'Current resource')])));
    });
  }

  test(`${kind} detail ignores aborted old resource pages even when transport resolves them`, async () => {
    await load(); const old = deferred();
    const { api, calls } = makeApi(({ resourceId, offset }) => offset ? old.promise : page([media(resourceId * 10, resourceId === 1 ? 'Old resource' : 'New resource')], resourceId === 1));
    const view = render(detail(kind, api)); await view.findByText('Old resource', { exact: true }); more(view);
    await waitFor(() => assert.equal(calls.length, 2)); const signal = calls[1].signal;
    view.rerender(detail(kind, api, 2)); await view.findByText('New resource', { exact: true });
    assert.equal(signal.aborted, true);
    await act(async () => old.resolve(page([media(99, 'Late obsolete page')])));
    assert.equal(visible(view, 'Late obsolete page'), false);
    assert.equal(visible(view, 'New resource'), true);
    assert.equal(calls[0].options.authenticated, false); assert.equal(calls[0].options.optionalAuth, true);
  });

  test(`${kind} detail resets media and pending requests for another workspace with the same numeric resource id`, async () => {
    await load(); const next = deferred();
    const { api, calls } = makeApi(({ bandId }) => bandId === 41 ? page([media(11, 'Original workspace media')]) : next.promise);
    const view = render(detail(kind, api)); await view.findByText('Original workspace media', { exact: true });
    view.rerender(detail(kind, api, 1, { band: { ...band, id: 42, slug: 'beta' }, workspaceKey: 'beta:account-b' }));
    await waitFor(() => assert.equal(calls.at(-1).bandId, 42));
    assert.equal(visible(view, 'Original workspace media'), false);
    await act(async () => next.resolve(page([media(21, 'Other workspace media')])));
    await view.findByText('Other workspace media', { exact: true });
    assert.equal(visible(view, 'Original workspace media'), false);
  });

  test(`${kind} detail permits one stale refresh per page and media, resetting when revisiting a resource`, async () => {
    await load();
    const { api, calls } = makeApi(({ resourceId }) => page([media(resourceId * 10, `Media ${resourceId}`)]));
    const view = render(detail(kind, api)); await view.findByText('Media 1', { exact: true });
    fireEvent.error(view.container.querySelector('video'));
    await waitFor(() => assert.equal(calls.length, 2));
    await waitFor(() => assert.equal(view.queryByText('미디어를 불러오는 중…') === null, true));
    fireEvent.error(view.container.querySelector('video'));
    await act(async () => {}); assert.equal(calls.length, 2);
    view.rerender(detail(kind, api, 2)); await view.findByText('Media 2', { exact: true });
    view.rerender(detail(kind, api, 1)); await view.findByText('Media 1', { exact: true });
    fireEvent.error(view.container.querySelector('video'));
    await waitFor(() => assert.equal(calls.length, 5));
    assert.equal(calls.at(-1).offset, 0);
  });

  test(`${kind} detail authoritative vote refresh replaces pages and retains server ordering`, async () => {
    await load(); let refreshed = false;
    const { api, calls } = makeApi(({ offset }) => refreshed ? page([media(12, 'New server first', { vote_score: 7 })]) : page([media(offset ? 12 : 11, offset ? 'Second page' : 'First page')], !offset),
      async (path, options) => { assert.match(path, /\/media\/11\/vote$/); assert.equal(options.method, 'PUT'); refreshed = true; return { viewer_vote: 1, media: media(11, 'Updated before authoritative refresh', { vote_score: 1 }) }; });
    const view = render(detail(kind, api)); await view.findByText('First page', { exact: true }); more(view);
    await view.findByText('Second page', { exact: true });
    fireEvent.click(view.getAllByRole('button', { name: '추천', exact: true })[0]);
    await view.findByText('New server first', { exact: true });
    assert.equal(view.container.querySelectorAll('.workspace-media').length, 1);
    assert.equal(visible(view, 'First page'), false); assert.equal(visible(view, 'Second page'), false);
    assert.equal(calls.at(-1).offset, 0);
    assert.equal(view.queryByRole('button', { name: '미디어 더 불러오기', exact: true }) === null, true);
  });

  test(`${kind} detail latest pagination request wins and aborts outstanding work on unmount`, async () => {
    await load(); const obsolete = deferred(); const unmounted = deferred(); let laterReads = 0;
    const { api, calls } = makeApi(({ offset }) => {
      if (!offset) return page([media(11, 'Initial page')], true);
      laterReads += 1;
      if (laterReads === 1) return obsolete.promise;
      if (laterReads === 3) return unmounted.promise;
      return page([media(12, 'Newest page')], true);
    });
    const view = render(detail(kind, api)); await view.findByText('Initial page', { exact: true }); more(view);
    await waitFor(() => assert.equal(calls.length, 2));
    // A stale URL refresh remains available while load-more is in flight.
    fireEvent.error(view.container.querySelector('video'));
    await waitFor(() => assert.equal(calls.length, 3));
    await waitFor(() => assert.equal(view.getByRole('button', { name: '미디어 더 불러오기', exact: true }).disabled, false));
    more(view); await view.findByText('Newest page', { exact: true });
    await act(async () => obsolete.resolve(page([media(99, 'Obsolete request')])));
    assert.equal(visible(view, 'Obsolete request'), false);
    more(view); await waitFor(() => assert.equal(laterReads, 3)); const signal = calls.at(-1).signal;
    view.unmount(); assert.equal(signal.aborted, true);
    await act(async () => unmounted.resolve(page([media(98, 'Unmounted request')])));
    assert.equal(view.container.textContent, '');
  });

  test(`${kind} detail StrictMode replay aborts its first request and ignores its late response`, async () => {
    await load(); const abandoned = deferred();
    const { api, calls } = makeApi((_, reads) => reads.length === 1 ? abandoned.promise : page([media(11, 'Strict current media')]));
    const view = render(detail(kind, api, 1, {}, true));
    await view.findByText('Strict current media', { exact: true });
    assert.equal(calls.length, 2); assert.equal(calls[0].signal.aborted, true); assert.equal(calls[1].signal.aborted, false);
    await act(async () => abandoned.resolve(page([media(99, 'Strict abandoned media')])));
    assert.equal(visible(view, 'Strict abandoned media'), false);
  });
}

for (const kind of ['song', 'rehearsal']) {
  test(`${kind} detail shows empty media and preserves a later refresh failure`, async () => {
    await load();
    const initial = makeApi(() => page([]));
    const view = render(detail(kind, initial.api));
    await view.findByText(/표시할 미디어가 없습니다/);
    const failed = makeApi(() => Promise.reject(new Error('Refresh failed')));
    view.rerender(detail(kind, failed.api));
    await view.findByText('미디어를 불러오지 못했습니다.');
    assert.equal(view.queryByText(/표시할 미디어가 없습니다/) === null, true);
  });
}

test('song actions respect independent permissions and dismiss without closing detail', async () => {
  await load();
  const { api } = makeApi(() => page([media(43, 'Take', { can_delete: true })]));
  const view = render(detail('song', api, 1, {}, false, { can_edit: true, can_change_public_override: true }));
  const track = (await view.findByText('Take')).closest('.workspace-media');
  assert.equal(view.queryByRole('button', { name: '삭제' }) === null, true);
  const trigger = view.getByRole('button', { name: '곡 더보기' });
  fireEvent.click(trigger);
  assert.ok(view.getByRole('button', { name: '이 곡만 공개' }));
  assert.equal(view.queryByRole('button', { name: '삭제' }) === null, true);
  fireEvent.keyDown(trigger, { key: 'Escape' });
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement === trigger, true);
  fireEvent.click(within(track).getByRole('button', { name: '미디어 더보기' }));
  assert.ok(within(track).getByRole('button', { name: '삭제' }));
  fireEvent.pointerDown(trigger);
  assert.equal(view.queryByRole('button', { name: '삭제' }) === null, true);
  view.rerender(detail('song', api, 1));
  assert.equal(view.queryByRole('button', { name: '곡 더보기' }) === null, true);
});

test('rehearsal assigns a song to the batch, lets files override it, and refreshes its own media', async () => {
  await load();
  const { UploadContext } = await vite.ssrLoadModule('/src/context/UploadContext.jsx');
  const { ServicePolicyContext } = await vite.ssrLoadModule('/src/context/ServicePolicyContext.jsx');
  const store = createUploadCompletionStore();
  const batches = [];
  const pendingUpload = deferred();
  const upload = {
    nativePending: [], transport: { kind: 'web' }, subscribeMediaCompletion: store.subscribe,
    uploadBatch: (batch) => { batches.push(batch); return pendingUpload.promise; },
  };
  const config = { policies: { ready: true, upload: { enabled: true, version: 'u1', default_visibility: 'MEMBERS', notice_url: '/upload-policy' } } };
  const uploadBand = { ...band, default_visibility: 'PUBLIC' };
  const songs = [{ id: 11, title: 'First song', effective_visibility: 'PUBLIC' }, { id: 12, title: 'Second song', effective_visibility: 'MEMBERS' }];
  const uploaded = media(55, 'Uploaded rehearsal clip');
  let hasUpload = false;
  const { api, calls } = makeApi(() => page(hasUpload ? [uploaded] : []));
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/api\/v2\/me$/);
    return { ok: true, json: async () => ({ user: { upload_policy_acceptance_required: false } }) };
  };
  try {
    const user = userEvent.setup({ document: dom.window.document });
    const view = render(h(MemoryRouter, null,
      h(ServicePolicyContext.Provider, { value: { config } },
        h(UploadContext.Provider, { value: upload }, detail('rehearsal', api, 27, { band: uploadBand }, false, { songs, effective_visibility: 'PUBLIC' })))));
    await view.findByText('표시할 미디어가 없습니다.');
    await user.upload(view.container.querySelector('input[type="file"]'), [
      new dom.window.File(['video'], 'practice.mp4', { type: 'video/mp4' }),
      new dom.window.File(['audio'], 'practice.m4a', { type: 'audio/mp4' }),
    ]);
    await user.selectOptions(view.getByLabelText('practice.mp4 연결할 곡'), '12');
    await user.selectOptions(view.getByLabelText('공개 범위'), 'PUBLIC');
    assert.ok(view.getByText(/유효 공개 범위: 밴드 멤버 전용/));
    await user.click(view.getByLabelText(/자동 처리·공개 범위/));
    const rights = view.getByLabelText(/선택한 파일을 이 범위로 게시/);
    await user.click(rights);
    assert.equal(view.getByRole('button', { name: '업로드 시작' }).disabled, true);
    const applyBulk = view.getByRole('button', { name: '모든 파일에 적용' });
    assert.equal(applyBulk.disabled, true);
    await user.selectOptions(view.getByLabelText('모든 파일에 연결할 곡'), '11');
    assert.equal(view.getByLabelText('practice.mp4 연결할 곡').value, '12');
    assert.equal(view.getByLabelText('practice.m4a 연결할 곡').value, '');
    assert.equal(rights.checked, true);
    await user.click(applyBulk);
    assert.equal(view.getByLabelText('practice.mp4 연결할 곡').value, '11');
    assert.equal(view.getByLabelText('practice.m4a 연결할 곡').value, '11');
    assert.equal(rights.checked, false);
    assert.equal(view.getByRole('button', { name: '업로드 시작' }).disabled, true);
    await user.selectOptions(view.getByLabelText('practice.mp4 연결할 곡'), '12');
    assert.ok(view.getByText(/유효 공개 범위: 전체 공개/));
    await user.click(rights);
    await user.click(view.getByRole('button', { name: '업로드 시작' }));
    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0].items.map(({ options }) => [options.file.name, options.songId, options.band.id, options.rehearsalId]), [
      ['practice.mp4', 12, 41, 27],
      ['practice.m4a', 11, 41, 27],
    ]);

    await act(async () => {
      store.publish({ target: { bandId: 42, songId: 12, rehearsalId: 27 }, media: { id: 99 } });
      store.publish({ target: { bandId: 41, songId: 12, rehearsalId: 28 }, media: { id: 98 } });
    });
    assert.equal(calls.length, 1);
    await act(async () => {
      hasUpload = true;
      store.publish({ target: { bandId: 41, songId: 12, rehearsalId: 27 }, media: uploaded });
      pendingUpload.resolve([]);
    });
    await view.findByText('Uploaded rehearsal clip', { exact: true });
    assert.equal(calls.length, 2);
    assert.equal(calls.at(-1).resourceId, 27);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('rehearsal upload needs an active membership and at least one linked song', async () => {
  await load();
  const { UploadContext } = await vite.ssrLoadModule('/src/context/UploadContext.jsx');
  const { api } = makeApi(() => page([]));
  const upload = { nativePending: [], transport: { kind: 'web' }, subscribeMediaCompletion: () => () => {} };
  const app = (songs, membership) => h(UploadContext.Provider, { value: upload },
    detail('rehearsal', api, 27, { band: { ...band, membership } }, false, { songs }));
  const view = render(app([], { status: 'active' }));
  await view.findByText('미디어를 올리려면 일정에 곡을 연결해 주세요.');
  assert.equal(view.container.querySelector('input[type="file"]') === null, true);
  const songs = [{ id: 11, title: 'Only song' }];
  view.rerender(app(songs, { status: 'ACTIVE' }));
  assert.equal(view.container.querySelector('input[type="file"]') !== null, true);
  const user = userEvent.setup({ document: dom.window.document });
  await user.upload(view.container.querySelector('input[type="file"]'), new dom.window.File(['video'], 'practice.mp4', { type: 'video/mp4' }));
  assert.equal(view.getByLabelText('practice.mp4 연결할 곡').value, '11');
  assert.equal(view.queryByRole('button', { name: '모든 파일에 적용' }) === null, true);
  view.rerender(app(songs, { status: 'left' }));
  assert.equal(view.queryByRole('region', { name: '합주 미디어 업로드' }) === null, true);
  assert.equal(view.container.querySelector('input[type="file"]') === null, true);
});

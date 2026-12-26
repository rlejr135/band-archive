import assert from 'node:assert/strict';
import test, { after, afterEach } from 'node:test';
import { JSDOM } from 'jsdom';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, Fragment, StrictMode } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { createTestViteServer } from '../../test/createTestViteServer.js';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
dom.window.HTMLElement.prototype.attachEvent = () => {};
dom.window.HTMLElement.prototype.detachEvent = () => {};

let vite; let workspace; let songScreen; let rehearsalScreen; let auth; let bands; let uploads; let servicePolicy;
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const response = (payload, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => payload });
const monthForTest = () => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${parts.find((part) => part.type === 'year').value}-${parts.find((part) => part.type === 'month').value}`;
};
const dashboardData = (month, overrides = {}) => ({
  band_id: 401,
  month,
  today: `${month}-14`,
  stats: { total_songs: 19, total_rehearsals: 33, status_counts: { Practice: 6, Completed: 7, OnHold: 3, Other: 3 } },
  practice_songs: Array.from({ length: 6 }, (_, index) => ({ id: 501 + index, title: `연습곡 ${index + 1}`, artist: '밴드' })),
  month_rehearsals: { items: [{ id: 601, title: '월간 합주', date: `${month}-14`, songs: [] }], pagination: { total: 1, has_more: false, next_offset: null } },
  upcoming_rehearsals: Array.from({ length: 4 }, (_, index) => ({ id: 701 + index, title: `다가오는 합주 ${index + 1}`, date: `${month}-20`, songs: [] })),
  featured_gallery: { id: 801, url: 'https://media.invalid/featured.jpg' },
  recent_gallery: Array.from({ length: 5 }, (_, index) => ({ id: 811 + index, url: `https://media.invalid/recent-${index + 1}.jpg`, filename: `사진 ${index + 1}` })),
  announcement: { id: 901, content: '이번 달 공지입니다.' },
  ...overrides,
});
const selectCalendarDay = async (view, day) => {
  const tile = [...view.container.querySelectorAll('.react-calendar__tile')].find((candidate) => (
    candidate.textContent.trim() === String(day)
    && !candidate.classList.contains('react-calendar__month-view__days__day--neighboringMonth')
  ));
  assert.ok(tile, `expected current-month calendar day ${day}`);
  await userEvent.click(tile);
};
const visitor = { user: null, getAccessToken: async () => null, refreshSession: async () => null, signOut: async () => {} };
const load = async () => {
  if (workspace) return;
  vite = await createTestViteServer({ envDir: false });
  workspace = await vite.ssrLoadModule('/src/components/workspace/BandWorkspace.jsx'); songScreen = await vite.ssrLoadModule('/src/components/workspace/songs/SongWorkspace.jsx'); rehearsalScreen = await vite.ssrLoadModule('/src/components/workspace/rehearsals/RehearsalWorkspace.jsx');
  auth = await vite.ssrLoadModule('/src/context/AuthContext.jsx');
  bands = await vite.ssrLoadModule('/src/context/BandContext.jsx');
  uploads = await vite.ssrLoadModule('/src/context/UploadContext.jsx');
  servicePolicy = await vite.ssrLoadModule('/src/context/ServicePolicyContext.jsx');
};
const QueryNavigation = () => {
  const navigate = useNavigate();
  return createElement('button', { type: 'button', onClick: () => navigate('/bands/detail-band/songs?song=502') }, '다른 곡 열기');
};
const ReadOnlyApp = ({ entry, strict = false, queryNavigation = false, authValue = visitor }) => {
  const routes = createElement(Fragment, null,
    queryNavigation && createElement(QueryNavigation),
    createElement(Routes, null,
      createElement(Route, { path: '/bands/:bandSlug', element: createElement(workspace.BandWorkspaceRoute) },
        createElement(Route, { index: true, element: createElement(workspace.BandDashboard) }),
        createElement(Route, { path: 'songs', element: createElement(songScreen.SongWorkspace) }),
        createElement(Route, { path: 'rehearsals', element: createElement(rehearsalScreen.RehearsalWorkspace) }),
      ),
    ),
  );
  return createElement(auth.AuthContext.Provider, { value: authValue },
    createElement(bands.BandContext.Provider, { value: { activeBands: [] } },
      createElement(MemoryRouter, { initialEntries: [entry] }, strict ? createElement(StrictMode, null, routes) : routes),
    ),
  );
};
const UploadableDashboard = ({ uploadBatch = async () => [] } = {}) => {
  const controller = { nativePending: [], transport: { kind: 'web' }, subscribeMediaCompletion: () => () => {}, uploadBatch };
  const config = { policies: { ready: true, upload: { enabled: true, version: 'u1', default_visibility: 'MEMBERS', notice_url: '/upload-policy' } } };
  const authValue = { ...visitor, user: { id: 'account-a' }, getAccessToken: async () => 'synthetic-token' };
  return createElement(uploads.UploadContext.Provider, { value: controller },
    createElement(servicePolicy.ServicePolicyContext.Provider, { value: { config } },
      createElement(ReadOnlyApp, { entry: '/bands/upload-band', authValue })));
};
after(async () => { await vite?.close(); dom.window.close(); });
afterEach(() => cleanup());

test('activity dashboard loads one scoped v2 bundle and bounds each summary section', async () => {
  await load(); const previousFetch = globalThis.fetch; const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const value = String(url); calls.push({ url: value, method: options.method || 'GET' });
    if (value.includes('/by-slug/activity-band')) return response({ band: { id: 401, slug: 'activity-band', name: '활동 밴드', description: '활동을 모아 봅니다.', membership: null } });
    if (value.includes('/bands/401/dashboard?')) return response({ dashboard: dashboardData(monthForTest()) });
    return response({});
  };
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/activity-band' }));
    await view.findByText('이번 달 공지입니다.');
    assert.ok(view.getByText('활동을 모아 봅니다.'));
    assert.equal(view.container.querySelector('.activity-stats .activity-stat strong').textContent, '19');
    assert.equal(view.container.querySelectorAll('.activity-stats .activity-stat strong')[1].textContent, '33');
    assert.ok(view.getByText('기타'));
    assert.equal(view.container.querySelectorAll('.activity-practice-list li').length, 5);
    assert.equal(view.container.querySelectorAll('.activity-upcoming .activity-rehearsal').length, 3);
    assert.equal(view.container.querySelectorAll('.activity-gallery-grid img').length, 4);
    assert.ok(view.container.querySelector('.activity-header .activity-featured img'));
    assert.ok(view.container.querySelector('.activity-header + .activity-main-grid > .activity-upcoming:first-child + .activity-calendar-card'));
    assert.equal(view.container.querySelector('.activity-calendar-dot').dataset.label, '월간 합주');
    assert.equal(view.getByRole('link', { name: /연습곡 1/ }).getAttribute('href'), '/bands/activity-band/songs?song=501');
    const dashboardCalls = calls.filter(({ url }) => url.includes('/dashboard?'));
    assert.equal(dashboardCalls.length, 1);
    assert.match(dashboardCalls[0].url, new RegExp(`/api/v2/bands/401/dashboard\\?month=${monthForTest()}&limit=25&offset=0`));
    assert.equal(calls.some(({ url }) => url.includes('/songs?') || url.includes('/rehearsals?') || url.includes('/gallery/featured') || /\/api\/[^v]/.test(url)), false);
    assert.equal(view.queryByRole('button', { name: /공지 작성|공지 수정/ }), null);
    view.unmount();
  } finally { globalThis.fetch = previousFetch; }
});

test('dashboard hides storage including reserved uploads and over-quota data for active members', async () => {
  await load();
  const previousFetch = globalThis.fetch;
  const requests = [];
  const gib = 1024 ** 3;
  let storage = { used_bytes: 1.25 * gib, reserved_bytes: 0.25 * gib, quota_bytes: 20 * gib };
  globalThis.fetch = async (url) => {
    const path = String(url);
    requests.push(path);
    if (path.includes('/by-slug/storage-band')) {
      return response({ band: { id: 401, slug: 'storage-band', name: '저장 공간 밴드', membership: { status: 'ACTIVE' } } });
    }
    return response({ dashboard: dashboardData(monthForTest(), { storage }) });
  };
  try {
    const authValue = { ...visitor, user: { id: 'account-a' }, getAccessToken: async () => 'synthetic-token' };
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/storage-band', authValue }));
    await view.findByText('이번 달 공지입니다.');
    assert.equal(view.queryByRole('meter'), null);
    assert.equal(view.queryByText(/업로드 예약|GiB/), null);
    assert.equal(requests.filter((path) => path.includes('/dashboard?')).length, 1);
    view.unmount();

    storage = { used_bytes: 32.25 * gib, reserved_bytes: 0, quota_bytes: 30 * gib };
    const exceeded = render(createElement(ReadOnlyApp, { entry: '/bands/storage-band', authValue }));
    await exceeded.findByText('이번 달 공지입니다.');
    assert.equal(exceeded.queryByRole('meter'), null);
    assert.equal(exceeded.queryByText(/한도를 초과|GiB/), null);
  } finally { globalThis.fetch = previousFetch; }
});

test('dashboard hides empty and missing storage regardless of membership', async () => {
  await load();
  const previousFetch = globalThis.fetch;
  const emptyStorage = { used_bytes: 0, reserved_bytes: 0, quota_bytes: 20 * 1024 ** 3 };
  let membership;
  let storage;
  globalThis.fetch = async (url) => String(url).includes('/by-slug/storage-band')
    ? response({ band: { id: 401, slug: 'storage-band', name: '저장 공간 밴드', membership } })
    : response({ dashboard: dashboardData(monthForTest(), { storage }) });
  try {
    for (const [currentMembership, currentStorage] of [
      [{ status: 'active' }, emptyStorage],
      [{ status: 'active' }, undefined],
      [{ status: 'active' }, { ...emptyStorage, quota_bytes: 0 }],
      [{ status: 'pending' }, emptyStorage],
      [null, emptyStorage],
    ]) {
      membership = currentMembership;
      storage = currentStorage;
      const view = render(createElement(ReadOnlyApp, { entry: '/bands/storage-band' }));
      await view.findByText('이번 달 공지입니다.');
      assert.equal(view.queryByRole('region', { name: '밴드 저장 공간' }), null);
      view.unmount();
    }
  } finally { globalThis.fetch = previousFetch; }
});

test('dashboard section actions share button styling and keep member-only scheduling and content links intact', async () => {
  await load(); const previousFetch = globalThis.fetch;
  let membership = { status: 'active', role: 'member' };
  globalThis.fetch = async (url) => {
    const value = String(url);
    if (value.includes('/by-slug/action-band')) return response({ band: { id: 401, slug: 'action-band', name: '활동 밴드', membership } });
    if (value.includes('/bands/401/dashboard?')) return response({ dashboard: dashboardData(monthForTest(), { announcement: { id: 901, content: '요약 공지', content_truncated: true } }) });
    return response({});
  };
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/action-band' }));
    await view.findByText('요약 공지');
    const actions = [
      ['전체 곡 보기', 'songs'], ['갤러리', 'gallery'], ['전체 목록', 'songs'],
      ['일정 조율하기', 'availability'], ['전체 일정', 'rehearsals'], ['사진 더 보기', 'gallery'],
    ];
    for (const [name, path] of actions) {
      const namedLink = [...view.container.querySelectorAll('.band-activity-dashboard a')].find((entry) => (entry.getAttribute('aria-label') || entry.textContent) === name);
      assert.ok(namedLink);
      assert.equal(namedLink?.getAttribute('href'), `/bands/action-band/${path}`);
      assert.ok(namedLink.classList.contains(name === '전체 곡 보기' ? 'primary-btn' : 'secondary-btn'));
      assert.ok(namedLink.classList.contains('activity-action'));
    }
    const scheduleGroup = view.container.querySelector('.activity-upcoming .activity-card-actions');
    assert.equal(scheduleGroup.querySelectorAll('a').length, 2);
    assert.equal(view.container.querySelector('.activity-upcoming-empty') === null, true);
    assert.equal(view.getAllByRole('link', { name: '일정 조율하기' }).length, 1);
    assert.equal(scheduleGroup.textContent.includes('·'), false);
    assert.ok(view.getByRole('button', { name: '전체 공지 보기' }).classList.contains('activity-action'));
    const songLink = view.getByRole('link', { name: '연습곡 1 밴드' });
    assert.equal(songLink.getAttribute('href'), '/bands/action-band/songs?song=501');
    assert.equal(songLink.classList.contains('activity-action'), false);
    assert.equal(view.container.querySelector('.react-calendar__tile.activity-action'), null);
    view.unmount();
    for (const next of [null, { status: 'pending', role: 'member' }]) {
      membership = next;
      const visitorView = render(createElement(ReadOnlyApp, { entry: '/bands/action-band' }));
      await visitorView.findByText('요약 공지');
      assert.equal(visitorView.queryByRole('link', { name: '일정 조율하기' }), null);
      assert.ok(visitorView.getByRole('link', { name: '전체 일정' }).classList.contains('activity-action'));
      visitorView.unmount();
    }
  } finally { globalThis.fetch = previousFetch; }
});

test('dashboard consistently labels types on upcoming rehearsals, month calendar and selected-day summaries', async () => {
  await load(); const previousFetch = globalThis.fetch; const month = monthForTest();
  globalThis.fetch = async (url) => {
    const value = String(url);
    if (value.includes('/by-slug/rehearsal-types')) return response({ band: { id: 401, slug: 'rehearsal-types', name: '유형 밴드', membership: null } });
    if (value.includes('/bands/401/dashboard?')) return response({ dashboard: dashboardData(month, {
      month_rehearsals: { items: [{ id: 603, title: '추가 합주', date: `${month}-14`, rehearsal_type: 'EXTRA', songs: [] }], pagination: { total: 1, has_more: false } },
      upcoming_rehearsals: [{ id: 704, title: '공연', date: `${month}-20`, rehearsal_type: 'LIVE', songs: [] }],
    }) });
    return response({});
  };
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/rehearsal-types' }));
    await view.findByText('공연'); assert.equal(view.getByText('라이브공연').getAttribute('data-rehearsal-type'), 'LIVE');
    await selectCalendarDay(view, 14);
    assert.equal(view.getByText('추가합주').getAttribute('data-rehearsal-type'), 'EXTRA');
    assert.ok(view.getByLabelText('1개 합주: 추가합주'));
  } finally { globalThis.fetch = previousFetch; }
});

test('monthly rehearsal uploads lazily load all linked songs and submit the selected song and rehearsal from the dashboard', async () => {
  await load();
  const previousFetch = globalThis.fetch;
  const month = monthForTest();
  const songs = Array.from({ length: 6 }, (_, index) => ({ id: 501 + index, title: `업로드곡 ${index + 1}`, effective_visibility: 'PUBLIC' }));
  const item = { id: 601, title: '월간 합주', date: `${month}-14`, effective_visibility: 'MEMBERS', songs };
  const batches = [];
  let detailReads = 0;
  globalThis.fetch = async (url) => {
    const path = String(url);
    if (path.includes('/by-slug/upload-band')) return response({ band: { id: 401, slug: 'upload-band', name: '업로드 밴드', membership: { status: 'ACTIVE' }, default_visibility: 'PUBLIC' } });
    if (path.includes('/bands/401/dashboard?')) return response({ dashboard: dashboardData(month, {
      month_rehearsals: { items: [{ ...item, songs: songs.slice(0, 5), has_more_songs: true }], pagination: { total: 1, has_more: false } },
    }) });
    if (path.endsWith('/api/v2/bands/401/rehearsals/601')) {
      detailReads += 1;
      return response({ rehearsal: detailReads === 1 ? { ...item, band_id: 402 } : item });
    }
    if (path.endsWith('/api/v2/me')) return response({ user: { upload_policy_acceptance_required: false } });
    throw new Error(`Unexpected request: ${path}`);
  };
  try {
    const user = userEvent.setup({ document: dom.window.document });
    const view = render(createElement(UploadableDashboard, { uploadBatch: async (batch) => { batches.push(batch); return []; } }));
    await view.findByText('이번 달 공지입니다.');
    await selectCalendarDay(view, 14);
    const open = view.getByRole('button', { name: '월간 합주 미디어 업로드' });
    assert.equal(view.getAllByRole('button', { name: /미디어 업로드/ }).length, 1);
    assert.equal(view.getByRole('link', { name: '월간 합주' }).getAttribute('href'), '/bands/upload-band/rehearsals?rehearsal=601');
    assert.equal(open.getAttribute('aria-expanded'), 'false');
    assert.equal(detailReads, 0);
    await user.click(open);
    await view.findByText('요청한 항목을 찾을 수 없습니다.');
    assert.equal(view.container.querySelector('input[type="file"]') === null, true);
    await user.click(view.getByRole('button', { name: '다시 시도' }));
    await view.findByRole('region', { name: '합주 미디어 업로드' });
    assert.equal(detailReads, 2);
    await user.upload(view.container.querySelector('input[type="file"]'), new dom.window.File(['video'], 'practice.mp4', { type: 'video/mp4' }));
    const picker = view.getByLabelText('practice.mp4 연결할 곡');
    assert.equal(picker.options.length, 7);
    await user.selectOptions(picker, '506');
    await user.selectOptions(view.getByLabelText('공개 범위'), 'PUBLIC');
    assert.ok(view.getByText(/유효 공개 범위: 밴드 멤버 전용/));
    await user.click(view.getByLabelText(/자동 처리·공개 범위/));
    await user.click(view.getByLabelText(/선택한 파일을 이 범위로 게시/));
    await user.click(view.getByRole('button', { name: '업로드 시작' }));
    assert.equal(batches.length, 1);
    const { band, songId, rehearsalId } = batches[0].items[0].options;
    assert.deepEqual({ bandId: band.id, songId, rehearsalId }, { bandId: 401, songId: 506, rehearsalId: 601 });
    assert.equal(view.getByRole('link', { name: '월간 합주' }).getAttribute('href'), '/bands/upload-band/rehearsals?rehearsal=601');
  } finally { globalThis.fetch = previousFetch; }
});

test('a date change cancels a rehearsal upload lookup and pending members cannot open it', async () => {
  await load();
  const previousFetch = globalThis.fetch;
  const month = monthForTest();
  const item = { id: 601, title: '월간 합주', date: `${month}-14`, start_date: `${month}-14`, end_date: `${month}-15`, songs: [] };
  const pending = deferred();
  const signals = [];
  let membership = { status: 'active' };
  globalThis.fetch = async (url, options) => {
    const path = String(url);
    if (path.includes('/by-slug/upload-band')) return response({ band: { id: 401, slug: 'upload-band', name: '업로드 밴드', membership } });
    if (path.includes('/bands/401/dashboard?')) return response({ dashboard: dashboardData(month, {
      month_rehearsals: { items: [item], pagination: { total: 1, has_more: false } },
    }) });
    if (path.endsWith('/api/v2/bands/401/rehearsals/601')) {
      signals.push(options.signal);
      return signals.length === 1 ? pending.promise : response({ rehearsal: item });
    }
    throw new Error(`Unexpected request: ${path}`);
  };
  try {
    const view = render(createElement(UploadableDashboard));
    await view.findByText('이번 달 공지입니다.');
    await selectCalendarDay(view, 14);
    await userEvent.click(view.getByRole('button', { name: '월간 합주 미디어 업로드' }));
    await waitFor(() => assert.equal(signals.length, 1));
    assert.ok(view.getByText('업로드할 곡을 불러오는 중입니다…'));
    await selectCalendarDay(view, 15);
    assert.equal(signals[0].aborted, true);
    await userEvent.click(view.getByRole('button', { name: '월간 합주 미디어 업로드' }));
    await view.findByText('미디어를 올리려면 일정에 곡을 연결해 주세요.');
    await act(async () => pending.resolve(response({ rehearsal: { ...item, songs: [{ id: 500, title: '이전 조회의 곡' }] } })));
    assert.equal(view.container.querySelector('input[type="file"]') === null, true);
    view.unmount();

    membership = { status: 'pending' };
    const pendingView = render(createElement(UploadableDashboard));
    await pendingView.findByText('이번 달 공지입니다.');
    await selectCalendarDay(pendingView, 14);
    assert.equal(pendingView.queryByRole('button', { name: /미디어 업로드/ }) === null, true);
    assert.equal(signals.length, 2);
  } finally { globalThis.fetch = previousFetch; }
});

test('empty upcoming card has exactly one prominent scheduling link in its centered body for active members', async () => {
  await load(); const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).includes('/by-slug/empty-band')
    ? response({ band: { id: 401, slug: 'empty-band', name: '활동 밴드', membership: { status: 'active', role: 'member' } } })
    : response({ dashboard: dashboardData(monthForTest(), { upcoming_rehearsals: [] }) });
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/empty-band' })); await view.findByText('예정된 합주가 없습니다.');
    const card = view.container.querySelector('.activity-upcoming'); const body = card.querySelector('.activity-upcoming-empty'); const action = view.getByRole('link', { name: '일정 조율하기' });
    assert.equal(view.getAllByRole('link', { name: '일정 조율하기' }).length, 1); assert.equal(body.contains(action), true);
    assert.ok(action.classList.contains('primary-btn')); assert.ok(action.classList.contains('activity-action')); assert.ok(action.classList.contains('activity-schedule-cta'));
    assert.equal(action.getAttribute('href'), '/bands/empty-band/availability');
    const header = card.querySelector('.activity-card-heading'); assert.equal(header.querySelectorAll('a').length, 1); assert.equal(header.querySelector('a').textContent, '전체 일정'); assert.equal(header.querySelector('a').getAttribute('href'), '/bands/empty-band/rehearsals');
  } finally { globalThis.fetch = previousFetch; }
});

test('empty upcoming card does not expose scheduling to visitors or pending memberships', async () => {
  await load(); const previousFetch = globalThis.fetch; let membership = null;
  globalThis.fetch = async (url) => String(url).includes('/by-slug/empty-public')
    ? response({ band: { id: 401, slug: 'empty-public', name: '공개 밴드', membership } })
    : response({ dashboard: dashboardData(monthForTest(), { upcoming_rehearsals: [] }) });
  try {
    for (const next of [null, { status: 'pending', role: 'member' }]) {
      membership = next; const view = render(createElement(ReadOnlyApp, { entry: '/bands/empty-public' })); await view.findByText('예정된 합주가 없습니다.');
      assert.equal(view.queryByRole('link', { name: '일정 조율하기' }) === null, true); assert.equal(view.container.querySelector('.activity-schedule-cta') === null, true);
      assert.equal(view.getByRole('link', { name: '전체 일정' }).getAttribute('href'), '/bands/empty-public/rehearsals'); view.unmount();
    }
  } finally { globalThis.fetch = previousFetch; }
});

test('dashboard load failure offers the same styled retry action and recovers without changing band', async () => {
  await load(); const previousFetch = globalThis.fetch; let failed = true;
  globalThis.fetch = async (url) => {
    const value = String(url);
    if (value.includes('/by-slug/retry-band')) return response({ band: { id: 401, slug: 'retry-band', name: '재시도 밴드', membership: null } });
    if (value.includes('/bands/401/dashboard?')) return failed ? response({}, 500) : response({ dashboard: dashboardData(monthForTest()) });
    return response({});
  };
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/retry-band' }));
    const retry = await view.findByRole('button', { name: '다시 시도' });
    assert.ok(retry.classList.contains('secondary-btn'));
    assert.ok(retry.classList.contains('activity-action'));
    failed = false;
    await userEvent.click(retry);
    await view.findByText('이번 달 공지입니다.');
    assert.equal(view.getByRole('link', { name: '전체 곡 보기' }).getAttribute('href'), '/bands/retry-band/songs');
    view.unmount();
  } finally { globalThis.fetch = previousFetch; }
});

test('workspace management navigation follows both server permissions, not membership or platform role labels', async () => {
  await load(); const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const value = String(url);
    if (value.includes('/by-slug/nav-manager')) return response({ band: { id: 401, slug: 'nav-manager', name: '관리 밴드', membership: { role: 'member' }, permissions: { can_manage_members: true, can_manage_invites: true } } });
    if (value.includes('/by-slug/nav-denied')) return response({ band: { id: 402, slug: 'nav-denied', name: '비관리 밴드', membership: { role: 'owner' }, permissions: { can_manage_members: false, can_manage_invites: false }, platform_role: 'superadmin' } });
    if (value.includes('/bands/401/dashboard?')) return response({ dashboard: dashboardData(monthForTest()) });
    if (value.includes('/bands/402/dashboard?')) return response({ dashboard: dashboardData(monthForTest(), { band_id: 402 }) });
    return response({});
  };
  try {
    const manager = render(createElement(ReadOnlyApp, { entry: '/bands/nav-manager' }));
    await manager.findByText('이번 달 공지입니다.');
    assert.equal(manager.getByRole('link', { name: '관리' }).getAttribute('href'), '/bands/nav-manager/manage'); manager.unmount();
    const denied = render(createElement(ReadOnlyApp, { entry: '/bands/nav-denied' }));
    await denied.findByText('이번 달 공지입니다.');
    assert.equal(denied.queryByRole('link', { name: '관리' }), null); denied.unmount();
  } finally { globalThis.fetch = previousFetch; }
});

test('month pages append updated rows, dedupe ids, and expose missing-row paging', async () => {
  await load(); const previousFetch = globalThis.fetch; const reads = [];
  globalThis.fetch = async (url) => {
    const value = String(url);
    if (value.includes('/by-slug/month-band')) return response({ band: { id: 401, slug: 'month-band', name: '월간 밴드', membership: null } });
    if (value.includes('/bands/401/dashboard?')) {
      const parsed = new URL(value, 'http://localhost'); const month = parsed.searchParams.get('month'); const offset = parsed.searchParams.get('offset'); reads.push({ month, offset });
      if (offset === '25') return response({ dashboard: dashboardData(month, {
        month_rehearsals: { items: [{ id: 601, title: '갱신된 합주', date: `${month}-14` }, { id: 602, title: '두 번째 합주', date: `${month}-14` }], pagination: { total: 26, has_more: false, next_offset: null } },
      }) });
      return response({ dashboard: dashboardData(month, {
        month_rehearsals: { items: [{ id: 601, title: '첫 합주', date: `${month}-14` }], pagination: { total: 26, has_more: true, next_offset: 25 } },
      }) });
    }
    return response({});
  };
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/month-band' }));
    await view.findByText('1 / 26건 표시');
    await selectCalendarDay(view, 14);
    await view.findByText('첫 합주');
    assert.ok(view.getByText(/이 달의 일정 일부만 표시 중입니다/));
    await userEvent.click(view.getByRole('button', { name: /이 달 합주 더 불러오기/ }));
    await view.findByText('2 / 26건 표시');
    assert.equal(view.getAllByText('갱신된 합주').length, 1);
    assert.equal(view.getAllByText('두 번째 합주').length, 1);
    assert.deepEqual(reads.map(({ offset }) => offset), ['0', '25']);
    view.unmount();
  } finally { globalThis.fetch = previousFetch; }
});

test('StrictMode dashboard effect replay still completes the successful scoped load', async () => {
  await load(); const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const value = String(url);
    if (value.includes('/by-slug/strict-band')) return response({ band: { id: 401, slug: 'strict-band', name: 'Strict 밴드', membership: null } });
    if (value.includes('/bands/401/dashboard?')) return response({ dashboard: dashboardData(monthForTest()) });
    return response({});
  };
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/strict-band', strict: true }));
    await view.findByText('이번 달 공지입니다.');
    assert.equal(view.queryByText('대시보드를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'), null);
    view.unmount();
  } finally { globalThis.fetch = previousFetch; }
});

test('image URL refresh during month append does not cancel or overwrite the appended page', async () => {
  await load(); const previousFetch = globalThis.fetch; const append = deferred(); let dashboardReads = 0;
  globalThis.fetch = async (url) => {
    const value = String(url);
    if (value.includes('/by-slug/append-image-band')) return response({ band: { id: 401, slug: 'append-image-band', name: '페이지 밴드', membership: null } });
    if (value.includes('/bands/401/dashboard?')) {
      const parsed = new URL(value, 'http://localhost'); const month = parsed.searchParams.get('month'); const offset = parsed.searchParams.get('offset');
      if (offset === '25') return append.promise;
      dashboardReads += 1;
      const imageUrl = dashboardReads > 1 ? 'https://media.invalid/append-fresh.jpg' : 'https://media.invalid/append-expired.jpg';
      return response({ dashboard: dashboardData(month, { featured_gallery: { id: 801, url: imageUrl }, month_rehearsals: { items: [{ id: 601, title: '첫 페이지 합주', date: `${month}-14` }], pagination: { total: 2, has_more: true, next_offset: 25 } } }) });
    }
    return response({});
  };
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/append-image-band' }));
    await view.findByText('1 / 2건 표시');
    await selectCalendarDay(view, 14);
    await view.findByText('첫 페이지 합주');
    await userEvent.click(view.getByRole('button', { name: /이 달 합주 더 불러오기/ }));
    await waitFor(() => assert.equal(view.getByRole('button', { name: /합주를 불러오는 중/ }).disabled, true));
    fireEvent.error(view.getByAltText('대표 갤러리 사진'));
    await waitFor(() => assert.equal(view.getByAltText('대표 갤러리 사진').getAttribute('src'), 'https://media.invalid/append-fresh.jpg'));
    append.resolve(response({ dashboard: dashboardData(monthForTest(), {
      month_rehearsals: { items: [{ id: 602, title: '추가 페이지 합주', date: `${monthForTest()}-14` }], pagination: { total: 2, has_more: false, next_offset: null } },
    }) }));
    await view.findByText('2 / 2건 표시');
    assert.equal(view.getByText('추가 페이지 합주').textContent, '추가 페이지 합주');
    assert.equal(view.queryByRole('button', { name: /이 달 합주 더 불러오기/ }), null);
    view.unmount();
  } finally { append.resolve(response({ dashboard: dashboardData(monthForTest()) })); globalThis.fetch = previousFetch; }
});

test('image refresh happens once per workspace/month/image and placeholder is non-blocking', async () => {
  await load(); const previousFetch = globalThis.fetch; let dashboardReads = 0;
  globalThis.fetch = async (url) => {
    const value = String(url);
    if (value.includes('/by-slug/image-band')) return response({ band: { id: 401, slug: 'image-band', name: '사진 밴드', membership: null } });
    if (value.includes('/bands/401/dashboard?')) {
      dashboardReads += 1;
      const imageUrl = dashboardReads > 1 ? 'https://media.invalid/fresh.jpg' : 'https://media.invalid/expired.jpg';
      return response({ dashboard: dashboardData(monthForTest(), { featured_gallery: { id: 801, url: imageUrl } }) });
    }
    return response({});
  };
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/image-band' }));
    fireEvent.error(await view.findByAltText('대표 갤러리 사진'));
    await waitFor(() => assert.equal(view.getByAltText('대표 갤러리 사진').getAttribute('src'), 'https://media.invalid/fresh.jpg'));
    fireEvent.error(view.getByAltText('대표 갤러리 사진'));
    await waitFor(() => assert.ok(view.container.querySelector('.activity-image-placeholder-featured')));
    assert.equal(dashboardReads, 2);
    assert.ok(view.getByText('이번 달 공지입니다.'));
    view.unmount();
  } finally { globalThis.fetch = previousFetch; }
});

for (const status of [200, 500]) {
  test(`five concurrent image errors share a single dashboard refresh (HTTP ${status})`, async () => {
    await load();
    const previousFetch = globalThis.fetch;
    const refresh = deferred();
    const dashboard = dashboardData(monthForTest());
    let reads = 0;
    globalThis.fetch = async (url) => {
      const value = String(url);
      if (value.includes('/by-slug/image-band')) return response({ band: { id: 401, slug: 'image-band', name: '사진 밴드', membership: null } });
      if (value.includes('/bands/401/dashboard?')) return ++reads === 1 ? response({ dashboard }) : refresh.promise;
      return response({});
    };
    try {
      const view = render(createElement(ReadOnlyApp, { entry: '/bands/image-band' }));
      const labels = ['대표 갤러리 사진', '사진 1', '사진 2', '사진 3', '사진 4'];
      await view.findByAltText(labels[0]);
      for (const label of labels) {
        await act(async () => { fireEvent.error(view.getByAltText(label)); });
      }
      assert.equal(reads, 2);
      const renewed = (image) => ({ ...image, url: image.url + '?fresh' });
      await act(async () => refresh.resolve(response({
        dashboard: { ...dashboard, featured_gallery: renewed(dashboard.featured_gallery), recent_gallery: dashboard.recent_gallery.map(renewed) },
      }, status)));
      if (status === 200) {
        for (const label of labels) {
          const image = view.getByAltText(label);
          assert.match(image.src, /\?fresh$/);
          await act(async () => { fireEvent.error(image); });
        }
      }
      assert.equal(reads, 2);
      assert.equal(view.container.querySelectorAll('.activity-image-placeholder').length, 5);
      assert.ok(view.getByText('이번 달 공지입니다.'));
    } finally {
      refresh.resolve(response({}, 500));
      globalThis.fetch = previousFetch;
    }
  });
}

test('dashboard ignores a late previous-account bundle after an in-place account switch', async () => {
  await load(); const previousFetch = globalThis.fetch; const firstBundle = deferred(); let bandReads = 0;
  globalThis.fetch = async (url) => {
    const value = String(url);
    if (value.includes('/by-slug/account-dashboard')) {
      bandReads += 1;
      return response({ band: { id: bandReads === 1 ? 401 : 402, slug: 'account-dashboard', name: `계정 ${bandReads}`, membership: null } });
    }
    if (value.includes('/bands/401/dashboard?')) return firstBundle.promise;
    if (value.includes('/bands/402/dashboard?')) return response({ dashboard: dashboardData(monthForTest(), { band_id: 402, announcement: { id: 902, content: '현재 계정 대시보드' } }) });
    return response({});
  };
  const account = (id) => ({ user: { id }, getAccessToken: async () => `token-${id}`, refreshSession: async () => `token-${id}`, signOut: async () => {} });
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/account-dashboard', authValue: account('a') }));
    await waitFor(() => assert.equal(bandReads, 1));
    view.rerender(createElement(ReadOnlyApp, { entry: '/bands/account-dashboard', authValue: account('b') }));
    await view.findByText('현재 계정 대시보드');
    await act(async () => { firstBundle.resolve(response({ dashboard: dashboardData(monthForTest(), { announcement: { id: 901, content: '이전 계정 대시보드' } }) })); });
    assert.equal(view.queryByText('이전 계정 대시보드'), null);
    assert.ok(view.getByText('현재 계정 대시보드'));
    view.unmount();
  } finally { firstBundle.resolve(response({ dashboard: dashboardData(monthForTest()) })); globalThis.fetch = previousFetch; }
});

test('a late by-id deep-link response cannot replace a newer selected song', async () => {
  await load(); const previousFetch = globalThis.fetch; const firstDetail = deferred(); const detailReads = [];
  globalThis.fetch = async (url) => {
    const value = String(url);
    if (value.includes('/by-slug/detail-band')) return response({ band: { id: 401, slug: 'detail-band', name: '상세 밴드', membership: null } });
    if (value.endsWith('/bands/401/songs?')) return response({ songs: [], pagination: { has_more: false } });
    if (value.endsWith('/bands/401/songs/501')) { detailReads.push('501'); return firstDetail.promise; }
    if (value.endsWith('/bands/401/songs/502')) { detailReads.push('502'); return response({ song: { id: 502, title: '새 선택 곡', artist: '밴드', band_id: 401 } }); }
    return response({});
  };
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/detail-band/songs?song=501', queryNavigation: true }));
    await waitFor(() => assert.deepEqual(detailReads, ['501']));
    await userEvent.click(view.getByRole('button', { name: '다른 곡 열기' }));
    await view.findByText('새 선택 곡');
    await act(async () => { firstDetail.resolve(response({ song: { id: 501, title: '이전 선택 곡', artist: '밴드', band_id: 401 } })); });
    assert.equal(view.queryByText('이전 선택 곡'), null);
    assert.ok(view.getByText('새 선택 곡'));
    view.unmount();
  } finally { firstDetail.resolve(response({ song: { id: 501, title: '이전 선택 곡', band_id: 401 } })); globalThis.fetch = previousFetch; }
});

test('dashboard links load authoritative song and rehearsal details by strict positive id', async () => {
  await load(); const previousFetch = globalThis.fetch; const calls = [];
  globalThis.fetch = async (url) => {
    const value = String(url); calls.push(value);
    if (value.includes('/by-slug/detail-band')) return response({ band: { id: 401, slug: 'detail-band', name: '상세 밴드', membership: null } });
    if (value.includes('/bands/401/dashboard?')) return response({ dashboard: dashboardData(monthForTest(), {
      practice_songs: [{ id: 501, title: '원본 연습곡', artist: '밴드' }],
      upcoming_rehearsals: [{ id: 701, title: '원본 합주', date: `${monthForTest()}-20`, songs: [{ id: 501, title: '원본 연습곡', status: 'Practice' }], has_more_songs: true }],
    }) });
    if (value.includes('/bands/401/songs?')) return response({ songs: [], pagination: { has_more: false } });
    if (value.endsWith('/bands/401/songs/501')) return response({ song: { id: 501, title: '권위 있는 곡 상세', artist: '밴드', band_id: 401 } });
    if (value.includes('/bands/401/rehearsals?')) return response({ rehearsals: [], pagination: { has_more: false } });
    if (value.endsWith('/bands/401/rehearsals/701')) return response({ rehearsal: { id: 701, title: '권위 있는 합주 상세', date: '2026-10-20', band_id: 401, songs: [] } });
    return response({});
  };
  try {
    const songView = render(createElement(ReadOnlyApp, { entry: '/bands/detail-band' }));
    await waitFor(() => assert.ok(songView.container.querySelector('a[href="/bands/detail-band/songs?song=501"]')));
    await userEvent.click(songView.container.querySelector('a[href="/bands/detail-band/songs?song=501"]'));
    await songView.findByText('권위 있는 곡 상세');
    assert.ok(calls.some((value) => value.endsWith('/api/v2/bands/401/songs/501')));
    songView.unmount();

    const rehearsalView = render(createElement(ReadOnlyApp, { entry: '/bands/detail-band' }));
    await waitFor(() => assert.ok(rehearsalView.container.querySelector('a[href="/bands/detail-band/rehearsals?rehearsal=701"]')));
    await userEvent.click(rehearsalView.container.querySelector('a[href="/bands/detail-band/rehearsals?rehearsal=701"]'));
    await rehearsalView.findByText('권위 있는 합주 상세');
    assert.ok(calls.some((value) => value.endsWith('/api/v2/bands/401/rehearsals/701')));
    rehearsalView.unmount();

    const invalidView = render(createElement(ReadOnlyApp, { entry: '/bands/detail-band/songs?song=01' }));
    await invalidView.findByRole('alert');
    assert.equal(calls.some((value) => /\/songs\/01(?:\?|$)/.test(value)), false);
    invalidView.unmount();
  } finally { globalThis.fetch = previousFetch; }
});

test('truncated announcement expands through the scoped read endpoint only when requested', async () => {
  await load(); const previousFetch = globalThis.fetch; const calls = [];
  globalThis.fetch = async (url) => {
    const value = String(url); calls.push(value);
    if (value.includes('/by-slug/notice-dashboard')) return response({ band: { id: 401, slug: 'notice-dashboard', name: '공지 밴드', membership: null } });
    if (value.includes('/bands/401/dashboard?')) return response({ dashboard: dashboardData(monthForTest(), { announcement: { id: 901, content: '앞부분', content_truncated: true, private_key: 'never render' } }) });
    if (value.endsWith('/bands/401/announcement')) return response({ announcement: { id: 901, content: '전체 공지 내용' } });
    return response({});
  };
  try {
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/notice-dashboard' }));
    await view.findByText('앞부분');
    assert.equal(calls.some((value) => value.endsWith('/announcement')), false);
    assert.equal(view.queryByText('never render'), null);
    await userEvent.click(view.getByRole('button', { name: '전체 공지 보기' }));
    await view.findByText('전체 공지 내용');
    assert.equal(calls.filter((value) => value.endsWith('/announcement')).length, 1);
    assert.equal(view.queryByRole('button', { name: /공지 작성|공지 수정/ }), null);
    view.unmount();
  } finally { globalThis.fetch = previousFetch; }
});

test('month navigation keeps the dashboard and focused calendar mounted through loading, stale replies, and retry', async () => {
  await load();
  const previousFetch = globalThis.fetch;
  const initial = monthForTest();
  const shiftedMonth = (offset) => {
    const [year, month] = initial.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7);
  };
  const first = deferred();
  const second = deferred();
  const reads = [];
  globalThis.fetch = async (url) => {
    const path = new URL(String(url), 'http://localhost');
    if (path.pathname.endsWith('/by-slug/calendar-band')) return response({ band: { id: 401, slug: 'calendar-band', name: '달력 밴드', membership: null } });
    if (path.pathname.endsWith('/bands/401/dashboard')) {
      const month = path.searchParams.get('month');
      reads.push(month);
      if (month === shiftedMonth(1)) return first.promise;
      if (month === shiftedMonth(2) && reads.filter((item) => item === month).length === 1) return second.promise;
      return response({ dashboard: dashboardData(month, {
        announcement: { id: 901, content: '요약 공지', content_truncated: true },
        month_rehearsals: { items: [{ id: 601, title: '선택한 달 합주', date: month + '-01' }], pagination: { total: 1, has_more: false } },
      }) });
    }
    if (path.pathname.endsWith('/bands/401/announcement')) return response({ announcement: { content: '펼친 공지' } });
    return response({});
  };
  try {
    const user = userEvent.setup({ document: dom.window.document });
    const view = render(createElement(ReadOnlyApp, { entry: '/bands/calendar-band' }));
    await user.click(await view.findByRole('button', { name: '전체 공지 보기' }));
    const announcement = await view.findByText('펼친 공지');
    const photo = view.getByAltText('대표 갤러리 사진');
    const next = view.container.querySelector('.react-calendar__navigation__next-button');
    assert.ok(next);
    await user.click(next);
    await view.findByText('이 달 합주를 불러오는 중입니다…');
    assert.equal(view.getByText('펼친 공지'), announcement);
    assert.equal(view.getByAltText('대표 갤러리 사진'), photo);
    assert.equal(dom.window.document.activeElement, next);
    assert.equal(view.queryByText('대시보드를 불러오는 중입니다…'), null);
    await waitFor(() => assert.deepEqual(reads, [initial, shiftedMonth(1)]));

    await user.click(next);
    await waitFor(() => assert.deepEqual(reads, [initial, shiftedMonth(1), shiftedMonth(2)]));
    await act(async () => second.resolve(response({}, 500)));
    assert.ok(view.getByText('이 항목을 불러오지 못했습니다. 다시 시도해 주세요.'));
    await act(async () => first.resolve(response({ dashboard: dashboardData(shiftedMonth(1), {
      announcement: { content: '이전 달 공지' },
    }) })));
    assert.equal(view.queryByText('이전 달 공지'), null);
    assert.equal(view.getByText('펼친 공지'), announcement);

    await user.click(view.getByRole('button', { name: '다시 시도' }));
    await view.findByRole('link', { name: '선택한 달 합주' });
    assert.deepEqual(reads, [initial, shiftedMonth(1), shiftedMonth(2), shiftedMonth(2)]);
    assert.equal(view.getByText('펼친 공지'), announcement);
    assert.equal(view.container.querySelector('.react-calendar__navigation__next-button'), next);
  } finally {
    first.resolve(response({}));
    second.resolve(response({}));
    globalThis.fetch = previousFetch;
  }
});

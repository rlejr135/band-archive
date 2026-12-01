import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { INITIAL_VIEWPORTS } from 'storybook/viewport';
import { AuthContext } from '../../context/AuthContext.jsx';
import { BandContext } from '../../context/BandContext.jsx';
import AvailabilityCalendar, { RehearsalTabs } from './AvailabilityCalendar.jsx';
import { AvailabilityWorkspace, BandWorkspace } from './BandWorkspace.jsx';
import { monthDays, seoulToday } from './availabilityState.js';

const members = [
  { membership_id: 101, display_name: '민지' },
  { membership_id: 102, display_name: '도윤' },
  { membership_id: 103, display_name: '서준' },
];

const snapshot = ({ canReset = false } = {}) => {
  const dates = monthDays(seoulToday().slice(0, 7));
  return {
    band_id: 7,
    generation: 4,
    my_membership_id: 101,
    members,
    notes: [{ membership_id: 102, date: dates[3], period: 'evening', body: '저녁에는 조금 늦을 수 있어요.', visibility: 'BAND', revision: 2 }],
    can_reset: canReset,
    reset_summary: canReset ? { days: 24, notes: 3 } : undefined,
    days: members.flatMap((member, memberIndex) => dates.map((date, dateIndex) => ({
      membership_id: member.membership_id,
      date,
      revision: dateIndex + 1,
      morning: (dateIndex + memberIndex) % 3 === 0 ? 'AVAILABLE' : 'UNAVAILABLE',
      afternoon: (dateIndex + memberIndex) % 2 === 0 ? 'AVAILABLE' : 'UNAVAILABLE',
      evening: dateIndex % 4 === 0 ? 'UNAVAILABLE' : 'AVAILABLE',
    }))),
  };
};

const CalendarStory = ({ owner = false }) => {
  const data = snapshot({ canReset: owner });
  const api = {
    requestJson: async (_path, options = {}) => options.method ? { changed: true, generation: data.generation } : data,
  };
  const band = {
    id: 7,
    slug: 'night-wave',
    name: '나이트 웨이브',
    membership: { status: 'active', role: owner ? 'owner' : 'member' },
  };
  return <MemoryRouter initialEntries={['/bands/night-wave/availability']}><AvailabilityCalendar band={band} api={api} workspaceKey="storybook-availability" /></MemoryRouter>;
};

const meta = {
  title: 'Schedule/MemberAvailability/AvailabilityCalendar',
  component: CalendarStory,
  parameters: {
    docs: {
      description: {
        component: 'MemberAvailability 달력은 활성 BandMembership별 오전·오후·저녁 가능 여부를 조율하는 화면입니다. 여기서 보이는 후보는 확정 Rehearsal·예약·출석을 만들지 않습니다.',
      },
    },
  },
};

export default meta;

export const MemberOverview = {};

export const OwnerResetState = { args: { owner: true } };

const previewBand = {
  id: 7, slug: 'night-wave', name: '나이트 웨이브',
  membership: { status: 'active', role: 'owner' },
  permissions: { can_view_roster: true, can_manage_members: true, can_manage_invites: true },
};
const previewPath = '/bands/night-wave';
const previewAuth = { user: { id: 'mobile-story' }, getAccessToken: async () => 'storybook-token' };
const previewSections = {
  'night-wave': '대시보드', songs: '곡', 'representative-media': '대표 미디어',
  rehearsals: '합주', members: '멤버', gallery: '갤러리', suggestions: '추천곡', manage: '관리',
};

function PreviewSection() {
  const section = useLocation().pathname.split('/').at(-1);
  return <section className="workspace-page">
    {section === 'rehearsals' && <RehearsalTabs band={previewBand} />}
    <h1>{previewSections[section]}</h1>
    <p>메뉴 이동을 확인하는 미리보기입니다.</p>
  </section>;
}

export const MobileWorkspace = {
  parameters: { layout: 'fullscreen', viewport: { options: INITIAL_VIEWPORTS } },
  globals: { viewport: { value: 'iphone12', isRotated: false } },
  beforeEach() {
    const originalFetch = globalThis.fetch;
    const data = snapshot();
    globalThis.fetch = async (input, options) => {
      const { pathname } = new URL(input, location.href);
      if (pathname === '/api/v2/bands/by-slug/night-wave') return Response.json({ band: previewBand });
      if (pathname === '/api/v2/bands/7/availability') return Response.json(data);
      if (pathname === '/api/v2/bands/7/availability/me/batch' && options?.method === 'PUT') {
        const { days } = JSON.parse(options.body);
        const changedDates = new Set(days.map((day) => day.date));
        data.days = [
          ...data.days.filter((day) => day.membership_id !== data.my_membership_id || !changedDates.has(day.date)),
          ...days.map((day) => ({ ...day, revision: day.revision + 1, membership_id: data.my_membership_id })),
        ];
        return Response.json({ generation: data.generation });
      }
      return Response.json({}, { status: 404 });
    };
    return () => { globalThis.fetch = originalFetch; };
  },
  render: () => <AuthContext.Provider value={previewAuth}>
    <BandContext.Provider value={{ activeBands: [previewBand] }}>
      <MemoryRouter initialEntries={[`${previewPath}/availability`]}>
        <Routes>
          <Route path="/bands/:bandSlug" element={<BandWorkspace />}>
            <Route path="availability" element={<AvailabilityWorkspace />} />
            <Route path="*" element={<PreviewSection />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </BandContext.Provider>
  </AuthContext.Provider>,
};

export const NoActiveMembership = {
  render: () => <MemoryRouter><AvailabilityCalendar band={{ id: 7, slug: 'night-wave', name: '나이트 웨이브', membership: null }} api={{ requestJson: async () => snapshot() }} workspaceKey="storybook-no-membership" /></MemoryRouter>,
};

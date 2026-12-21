import { INITIAL_VIEWPORTS } from 'storybook/viewport';
import { MemoryRouter, Link } from 'react-router-dom';
import BandActivityDashboard from './BandActivityDashboard.jsx';
import '../workspace/BandWorkspace.css';
import '../workspace/BandThemes.css';

const band = { id: 17, slug: 'demo', name: '들뜬', description: '키보드 구했다!!!@!!' };
const songs = ['한 페이지가 될 수 있게', '주저하는 연인들을 위해', '예뻤어'].map((title, id) => ({ id: id + 1, title }));
const photo = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="black"/><text x="40" y="57" text-anchor="middle" font-size="50" fill="orange">♫</text></svg>');
const dates = [2, 9, 16].map(offset => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
});
const upcoming = dates.map((date, i) => ({
  date, id: i + 1, title: i ? '신곡 연습' : '공연 준비', rehearsal_type: 'REGULAR', time: '18:00 – 20:00',
  location: i ? '홍대 합주실 B룸' : '홍대 합주실 A룸', songs,
}));
const api = {
  async requestJson(path) {
    const month = new URLSearchParams(path.split('?')[1]).get('month');
    const items = upcoming.filter(row => row.date.startsWith(month));
    return { dashboard: {
      band_id: band.id, month, featured_gallery: { id: 8, url: photo },
      upcoming_rehearsals: upcoming, practice_songs: songs,
      stats: { total_songs: 3, total_rehearsals: 3, status_counts: { Practice: 3 } },
      month_rehearsals: { items, pagination: { total: items.length, has_more: false } },
    } };
  },
};

function DashboardPreview() {
  return <MemoryRouter>
    <div className="band-workspace" data-band-theme="signal">
      <header className="workspace-header">
        <span className="workspace-brand">♫ 들뜬 <small>Archive</small></span>
        <nav aria-label="밴드 공간">{['대시보드', '곡', '대표 미디어', '합주', '멤버', '갤러리', '추천곡'].map((label, i) =>
          <Link key={label} className={i === 0 ? 'active' : ''} to="#">{label}</Link>)}</nav>
      </header>
      <main className="workspace-main"><BandActivityDashboard band={band} api={api} workspaceKey="dashboard-demo" /></main>
    </div>
  </MemoryRouter>;
}

export default {
  title: 'Band Workspace/Dashboard',
  component: DashboardPreview,
  parameters: { layout: 'fullscreen', viewport: { options: INITIAL_VIEWPORTS } },
};
export const Web = {};
export const Mobile = { globals: { viewport: { value: 'iphone12', isRotated: false } } };

import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import BandActivityDashboard from '../dashboard/BandActivityDashboard.jsx';
import { BandThemeControl } from './BandThemeControl.jsx';
import './BandWorkspace.css';
import './BandThemes.css';

const demoBand = {
  id: 17,
  slug: 'night-wave',
  name: '나이트 웨이브',
  theme: 'signal',
  description: '다음 무대까지, 우리가 쌓아가는 연습과 사운드.',
  permissions: { can_edit_band_theme: true },
};

const api = {
  async requestJson(path, options) {
    if (options?.method === 'PATCH') {
      return { band: { ...demoBand, theme: JSON.parse(options.body).theme } };
    }
    const month = new URLSearchParams(path.split('?')[1]).get('month');
    return { dashboard: {
      band_id: demoBand.id,
      month,
      announcement: { id: 1, content: '12월 쇼케이스의 후보곡과 필요한 장비를 다음 합주 전에 공유해 주세요.' },
      stats: { total_songs: 4, total_rehearsals: 2, status_counts: { Practice: 2, Completed: 2 } },
      practice_songs: [{ id: 2, title: 'City Lights', artist: '나이트 웨이브' }],
      upcoming_rehearsals: [{ id: 3, title: '쇼케이스 사전 합주', date: `${month}-28`, rehearsal_type: 'REGULAR' }],
    } };
  },
};

function BandThemeWorkspace({ canEdit = true }) {
  const [theme, setTheme] = useState(demoBand.theme);
  const band = { ...demoBand, theme, permissions: { can_edit_band_theme: canEdit } };
  return <MemoryRouter>
    <div className="band-workspace" data-band-theme={theme}>
      <header className="workspace-header">
        <span className="workspace-brand">{band.name}</span>
        <div className="workspace-actions"><BandThemeControl band={band} api={api} onSaved={setTheme} /></div>
      </header>
      <main className="workspace-main"><BandActivityDashboard band={band} api={api} workspaceKey="theme-story" /></main>
    </div>
  </MemoryRouter>;
}

export default { title: 'Design/Band Workspace Themes', component: BandThemeWorkspace, parameters: { layout: 'fullscreen' } };
export const Owner = {};
export const Member = { args: { canEdit: false } };

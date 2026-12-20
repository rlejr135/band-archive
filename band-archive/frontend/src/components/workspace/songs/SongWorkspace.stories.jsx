import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { RehearsalWorkspace } from '../rehearsals/RehearsalWorkspace.jsx';
import sample from '../featured-media/storybook-fixtures/sample.wav?no-inline';
import { userEvent } from 'storybook/test';
import { INITIAL_VIEWPORTS } from 'storybook/viewport';
import { AuthContext } from '../../../context/AuthContext.jsx';
import { WorkspaceContext } from '../WorkspaceContext.jsx';
import '../BandWorkspace.css';
import { SongWorkspace } from './SongWorkspace.jsx';

const songs = [
  { id: 14, title: '밤의 파도', artist: '나이트 웨이브', genre: '인디 록', memo: '두 번째 후렴부터 코러스를 함께 맞춰요.', created_at: '2026-11-28',
    rehearsals: [{ date: '2099-12-01', rehearsal_type: 'REGULAR' }] },
  { id: 12, title: '낮은 궤도', artist: '유성우', genre: '모던 록', memo: '마지막 네 마디는 드럼 신호에 맞춰 마무리합니다.', created_at: '2026-11-15',
    rehearsals: [{ date: '2026-11-18', rehearsal_type: 'REGULAR' }, { date: '2026-11-22', rehearsal_type: 'EXTRA' }, { date: '2026-11-25', rehearsal_type: 'LIVE' }] },
  { id: 13, title: '우리의 여름이 끝나기 전에', artist: '오후 다섯 시', genre: '팝 록', memo: '원곡보다 한 키 낮게 연주합니다.', created_at: '2026-10-07',
    rehearsals: [{ date: '2026-10-21', rehearsal_type: 'REGULAR' }] },
  { id: 11, title: 'Blue Hour', artist: '나이트 웨이브', genre: '펑크', memo: '베이스 리프부터 시작합니다.', created_at: '2026-09-01',
    rehearsals: Array.from({ length: 12 }, (_, i) => ({ date: `2026-10-${10 + i}`, rehearsal_type: 'REGULAR' })) },
].map(song => ({ ...song, status: 'Practice', effective_visibility: 'MEMBERS', can_edit: true }));

const workspace = {
  band: { id: 1, slug: 'night-wave', membership: { role: 'member' } },
  workspaceKey: 'song-preview',
  api: {
    requestJson: async (path, options) => {
      if (options?.method && options.method !== 'GET') throw new Error('Read-only preview');
      if (path.includes('/media?')) return { media: [] };
      const newest = path.includes('order=newest');
      return { songs: [...songs].sort((a, b) => newest ? b.created_at.localeCompare(a.created_at) : a.id - b.id) };
    },
  },
};

const sessions = songs[1].rehearsals.slice(1).map((session, index) => ({
  ...session, id: 20 + index, title: index ? '가을 정기 공연' : '공연 전 마지막 합주',
  time: '19:00', location: '홍대 웨이브홀', songs: [songs[1]], effective_visibility: 'MEMBERS',
  memo: '마지막 후렴에서 코러스를 함께 맞춰요.', can_edit: true,
}));
const tracks = ['전체 합주 Take 2', '라이브 녹음', '개인 연습'].map((display_name, index) => ({
  id: index + 1, display_name, song_id: 12, file_type: 'audio', effective_visibility: 'MEMBERS',
  playback: { audio_url: new URL(sample, window.location.href).href },
  rehearsal_id: sessions[index]?.id, rehearsal_date: sessions[index]?.date, rehearsal_type: sessions[index]?.rehearsal_type,
}));
const preview = { ...workspace, api: { requestJson: async (path, options) => {
  if (options?.method && options.method !== 'GET') throw new Error('Read-only preview');
  if (path.includes('/comments?')) return { comments: [] };
  if (path.endsWith('/songs/12')) return { song: songs[1] };
  if (path.includes('/songs/12/media?')) return { media: tracks };
  if (path.includes('/rehearsals?')) return { rehearsals: sessions };
  const session = sessions.find(item => path.includes('/rehearsals/' + item.id));
  if (session) return path.includes('/media?') ? { media: tracks.filter(track => track.rehearsal_id === session.id) } : { rehearsal: session };
  return workspace.api.requestJson(path, options);
} } };

export default {
  title: 'Band Workspace/Songs',
  component: SongWorkspace,
  parameters: { layout: 'fullscreen', viewport: { options: INITIAL_VIEWPORTS } },
  render: () => <MemoryRouter>
    <AuthContext.Provider value={{ user: { id: 'preview' } }}>
      <WorkspaceContext.Provider value={workspace}>
        <div className="band-workspace"><main className="workspace-main"><SongWorkspace /></main></div>
      </WorkspaceContext.Provider>
    </AuthContext.Provider>
  </MemoryRouter>,
};

const selectSong = async ({ canvas }) => userEvent.click(await canvas.findByRole('button', { name: /낮은 궤도/ }));
export const Desktop = { play: selectSong };
export const Mobile = { globals: { viewport: { value: 'iphone12', isRotated: false } } };
export const MobileDetail = { ...Mobile, play: selectSong };
const renderDetail = (path) => function PreviewDetail() {
  return <MemoryRouter initialEntries={['/bands/night-wave/' + path]}>
    <AuthContext.Provider value={{ user: { id: 'preview' } }}>
      <WorkspaceContext.Provider value={preview}>
        <div className="band-workspace"><main className="workspace-main"><Routes>
          <Route path="/bands/:slug/songs" element={<SongWorkspace />} />
          <Route path="/bands/:slug/rehearsals" element={<RehearsalWorkspace />} />
        </Routes></main></div>
      </WorkspaceContext.Provider>
    </AuthContext.Provider>
  </MemoryRouter>;
};
export const MediaDates = { render: renderDetail('songs?song=12') };
export const MobileMediaDates = { ...Mobile, ...MediaDates };
export const RehearsalDetail = { render: renderDetail('rehearsals?rehearsal=20') };
export const MobileRehearsalDetail = { ...Mobile, ...RehearsalDetail };
export const MobileDates = {
  ...Mobile,
  play: async ({ canvas }) => userEvent.click(await canvas.findByRole('button', { name: '합주 2회' })),
};

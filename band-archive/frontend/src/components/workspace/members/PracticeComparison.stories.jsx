import { userEvent } from 'storybook/test';
import { MemoryRouter } from 'react-router-dom';
import { INITIAL_VIEWPORTS } from 'storybook/viewport';
import { AuthContext } from '../../../context/AuthContext.jsx';
import { WorkspaceContext } from '../WorkspaceContext.jsx';
import { SongWorkspace } from '../songs/SongWorkspace.jsx';
import video from '../../../design-preview/practice-sample.webm?no-inline';
import audio from '../../../design-preview/practice-take.webm?no-inline';
import '../BandWorkspace.css';

function Preview({ audioOnly = false, missingLink = false }) {
  const song = { id: 1, title: 'On & On', artist: 'Cartoon',
    rehearsals: [{ id: 8, date: '2026-03-03', rehearsal_type: 'UNCLASSIFIED' },
      { id: 9, date: '2026-04-10', rehearsal_type: 'OTHER' }, { id: 10, date: '2026-05-10', rehearsal_type: 'LIVE' }],
    link: missingLink ? '' : 'https://www.youtube.com/watch?v=K4DyBUG242c' };
  const media = {
    id: 42, song_id: song.id, rehearsal_id: 8, display_name: audioOnly ? '합주 · 오디오 샘플' : '합주 · 영상 샘플',
    file_type: audioOnly ? 'audio' : 'video',
    playback: { url: new URL(audioOnly ? audio : video, window.location.href).href },
  };
  const workspace = {
    band: { id: 1, slug: 'preview', membership: { role: 'member' } }, workspaceKey: 'compare-preview',
    api: { async requestJson(path) {
      if (path.includes('/comments?')) return { comments: [] };
      if (path.includes('/songs?')) return { songs: [song] };
      if (path.includes('/songs/1/media?')) return { media: [media] };
      throw new Error('Unexpected preview request');
    } },
  };
  return <AuthContext.Provider value={{user:{id:'preview'}}}>
    <WorkspaceContext.Provider value={workspace}>
      <main className="band-workspace"><div className="workspace-main">
        <MemoryRouter><SongWorkspace /></MemoryRouter>
      </div></main>
    </WorkspaceContext.Provider>
  </AuthContext.Provider>;
}

const openComparison = async ({canvas}) => {
  await userEvent.click(await canvas.findByRole('button',{name:/On & On/}));
  await userEvent.click(await canvas.findByRole('button',{name:'원곡과 비교'}));
  await canvas.findByRole('dialog',{name:'원곡과 비교'});
};

export default {
  title:'Band Workspace/Practice Comparison', component: Preview,
  parameters:{layout:'fullscreen',viewport:{options:INITIAL_VIEWPORTS}},
};
export const Video = {play:openComparison};
export const Audio = {args:{audioOnly:true}, play:openComparison};
export const FromSong = {};
export const MissingLink = {args:{missingLink:true}, play:openComparison};
export const Mobile = {play:openComparison, globals:{viewport:{value:'iphone12',isRotated:false}}};

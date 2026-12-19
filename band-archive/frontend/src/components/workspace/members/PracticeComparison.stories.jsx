import { userEvent, within } from 'storybook/test';
import { INITIAL_VIEWPORTS } from 'storybook/viewport';
import { AuthContext } from '../../../context/AuthContext.jsx';
import { WorkspaceContext } from '../WorkspaceContext.jsx';
import { PersonalLogPlayback } from './PersonalLogPlayback.jsx';
import video from '../../../design-preview/practice-sample.webm?no-inline';
import audio from '../../../design-preview/practice-take.webm?no-inline';
import '../BandWorkspace.css';

const workspace = {
  band: { id: 1, slug: 'preview' },
  workspaceKey: 'compare-preview',
  api: {
    async requestJson(path) {
      if (path.includes('/processing')) return { processing: null };
      if (!path.includes('/songs?')) throw new Error('Unexpected preview request');
      return { songs: [
        { id: 1, title: 'On & On', artist: 'Cartoon', link: 'https://www.youtube.com/watch?v=K4DyBUG242c' },
        { id: 2, title: 'YouTube IFrame API', artist: 'YouTube Developers', link: 'https://youtu.be/M7lc1UVf-VE' },
        { id: 3, title: '밤의 파도', artist: '링크 미등록' },
      ] };
    },
  },
};
function Preview({ audioOnly = false }) {
  const log = {
    id: 42, title: audioOnly ? '기타 연습 · 오디오 샘플' : '합주 연습 · 영상 샘플',
    file_type: audioOnly ? 'audio' : 'video',
    playback: { url: new URL(audioOnly ? audio : video, window.location.href).href },
  };
  return <AuthContext.Provider value={{user:{id:'preview'}}}>
    <WorkspaceContext.Provider value={workspace}>
      <main className="band-workspace"><div className="workspace-main">
        <PersonalLogPlayback log={log} workspaceKey={workspace.workspaceKey} />
      </div></main>
    </WorkspaceContext.Provider>
  </AuthContext.Provider>;
}

const openComparison = async ({canvas}) => {
  await userEvent.click(await canvas.findByRole('button',{name:'원곡과 비교'}));
  const dialog = within(await canvas.findByRole('dialog'));
  await dialog.findByRole('option',{name:/On & On/});
  await userEvent.selectOptions(dialog.getByRole('combobox'), '1');
};

export default {
  title:'Band Workspace/Practice Comparison', component: Preview,
  parameters:{layout:'fullscreen',viewport:{options:INITIAL_VIEWPORTS}},
};
export const Video = {play:openComparison};
export const Audio = {args:{audioOnly:true}, play:openComparison};
export const FromLog = {};
export const Mobile = {play:openComparison, globals:{viewport:{value:'iphone12',isRotated:false}}};

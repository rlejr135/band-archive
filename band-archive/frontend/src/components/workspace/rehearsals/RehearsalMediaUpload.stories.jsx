import { useState } from 'react';
import { INITIAL_VIEWPORTS } from 'storybook/viewport';
import { AuthContext } from '../../../context/AuthContext.jsx';
import { ServicePolicyContext } from '../../../context/ServicePolicyContext.jsx';
import { UploadContext } from '../../../context/UploadContext.jsx';
import { RehearsalMediaUpload } from './RehearsalMediaUpload.jsx';

const band = { id: 1, name: 'Anything', membership: { status: 'active' } };
const songs = [{ id: 11, title: '첫 번째 곡' }, { id: 12, title: '두 번째 곡' }];
const policy = { config: { policies: { ready: true, upload: { enabled: false } } } };

const UploadExample = ({ linkedSongs = songs }) => {
  const [submitted, setSubmitted] = useState([]);
  const upload = {
    transport: { kind: 'web' },
    nativePending: [],
    subscribeMediaCompletion: () => () => {},
    uploadBatch: async ({ items }) => {
      setSubmitted(items.map(({ options }) => ({
        name: options.file.name,
        title: linkedSongs.find((song) => song.id === options.songId).title,
      })));
      return items.map(({ id }) => ({ id }));
    },
  };
  return <AuthContext.Provider value={{ user: { id: 1 } }}>
    <ServicePolicyContext.Provider value={policy}>
      <UploadContext.Provider value={upload}>
        <p>미리보기입니다. 업로드 결과는 이 화면에만 표시됩니다.</p>
        <RehearsalMediaUpload band={band} item={{ id: 7, songs: linkedSongs }} />
        {submitted.length > 0 && <ul aria-label="미리보기 업로드 결과">
          {submitted.map(({ name, title }, index) => <li key={index}>{name} → {title}</li>)}
        </ul>}
      </UploadContext.Provider>
    </ServicePolicyContext.Provider>
  </AuthContext.Provider>;
};

export default { title: 'Schedule/Rehearsal/RehearsalMediaUpload', component: UploadExample };

export const AssignSongs = {
  parameters: { viewport: { options: INITIAL_VIEWPORTS } },
  globals: { viewport: { value: 'iphone12', isRotated: false } },
  play: ({ canvasElement }) => {
    const files = new DataTransfer();
    files.items.add(new File(['sample'], '합주 영상.mp4', { type: 'video/mp4' }));
    files.items.add(new File(['sample'], '합주 음원.m4a', { type: 'audio/mp4' }));
    files.items.add(new File(['sample'], '두 번째 테이크.mp4', { type: 'video/mp4' }));
    const input = canvasElement.querySelector('input[type="file"]');
    input.files = files.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  },
};

export const NoLinkedSongs = { args: { linkedSongs: [] } };

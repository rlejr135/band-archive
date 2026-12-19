import { isActiveBandMembership } from '../../../services/bandMembership.js';
import { useCallback, useState } from 'react';
import { SongPublicOverride } from './SongPublicOverride.jsx';
import { SongActions } from './SongActions.jsx';
import { bandWorkspacePaths } from '../../../services/bandWorkspaceApi.js';
import { BandDeleteAction } from '../BandDeleteAction.jsx';
import { BandUploadInput } from '../BandUploadInput.jsx';
import { useWorkspace } from '../WorkspaceContext.jsx';
import { PAGE_SIZE } from '../workspaceReadSupport.js';
import { DetailMediaList } from '../media/DetailMediaList.jsx';
import { useDetailMedia } from '../media/useDetailMedia.js';

export const SongDetail = (props) => {
  const { band, workspaceKey } = useWorkspace();
  return <SongDetailContent key={`song:${workspaceKey}:${band.id}:${props.item.id}`} {...props} />;
};

const SongDetailContent = ({
  item,
  onEdit,
  onDeleted
}) => {
  const {
    band,
    api,
    workspaceKey
  } = useWorkspace();
  const mediaPath = useCallback(offset => bandWorkspacePaths.songMedia(band.id, item.id, {
    limit: PAGE_SIZE,
    offset
  }), [band.id, item.id]);
  const detailMedia = useDetailMedia({
    api, workspaceKey, resourceId: item.id, mediaPath
  });
  const { refreshAuthoritativeMedia } = detailMedia;
  const [changedSong, setChangedSong] = useState(null);
  const song = { ...item, ...changedSong };
  const savePublicOverride = (updated) => {
    setChangedSong(updated);
    refreshAuthoritativeMedia();
  };
  const visibility = song.archive_visibility || song.effective_visibility || song.visibility;
  const upload = isActiveBandMembership(band.membership) &&
    <BandUploadInput compact band={band} songId={item.id} parentVisibility={item.effective_visibility || item.visibility}
      onMediaComplete={refreshAuthoritativeMedia} />;
  return <article className="song-detail">
    <div className="song-info">
      <div className="song-meta">
        {item.status && <span className="song-status">{{ Practice: '연습 중', Completed: '완료', OnHold: '보류' }[item.status] || item.status}</span>}
        {visibility === 'MEMBERS' && <span>
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/></svg>
          멤버 전용
        </span>}
        {visibility === 'PUBLIC' && <span>{song.public_override ? '개별 공개' : '공개'}</span>}
      </div>
      <div className="song-heading">
        <div>
          <h2>{item.title}</h2>
          <p>{[item.artist, item.genre].filter(Boolean).join(' · ')}</p>
        </div>
        {item.can_edit && <button type="button" className="ui-action-btn song-edit" aria-label="수정" onClick={onEdit}>
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16 13-13a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-6 2zM14 6l4 4"/></svg>
          <span>수정</span>
        </button>}
        {(song.can_change_public_override || item.can_delete) && <SongActions label="곡 더보기">
          <SongPublicOverride song={song} band={band} api={api} onSaved={savePublicOverride} />
          <BandDeleteAction band={band} workspaceKey={workspaceKey} canDelete={item.can_delete} label="곡"
            path={bandWorkspacePaths.song(band.id, item.id)} onDeleted={onDeleted} />
        </SongActions>}
      </div>
      {item.memo && <p className="song-memo">
        <svg width="17" height="17" viewBox="0 0 24 24" aria-label="메모" role="img">
          <rect x="5" y="3" width="15" height="18" rx="2"/><path d="M3 7h4m-4 5h4m-4 5h4m3-9h6m-6 4h5"/>
        </svg>{item.memo}
      </p>}
    </div>
    <DetailMediaList detailMedia={detailMedia} song={song} upload={upload} />
  </article>;
};

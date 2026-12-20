import { DetailHeader } from '../DetailHeader.jsx';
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
    <BandUploadInput compact band={band} songId={item.id} rehearsals={item.rehearsals || []} parentVisibility={item.effective_visibility || item.visibility}
      onMediaComplete={refreshAuthoritativeMedia} />;
  return <article className="song-detail">
    <DetailHeader item={song} visibility={visibility} onEdit={onEdit}
      badge={item.status && <span className="song-status">{{ Practice: '연습 중', Completed: '완료', OnHold: '보류' }[item.status] || item.status}</span>}
      subtitle={[item.artist, item.genre].filter(Boolean).join(' · ')}>
        {(song.can_change_public_override || item.can_delete) && <SongActions label="곡 더보기">
          <SongPublicOverride song={song} band={band} api={api} onSaved={savePublicOverride} />
          <BandDeleteAction band={band} workspaceKey={workspaceKey} canDelete={item.can_delete} label="곡"
            path={bandWorkspacePaths.song(band.id, item.id)} onDeleted={onDeleted} />
        </SongActions>}
    </DetailHeader>
    <DetailMediaList detailMedia={detailMedia} song={song} upload={upload} />
  </article>;
};

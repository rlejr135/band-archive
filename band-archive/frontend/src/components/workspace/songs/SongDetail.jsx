import { isActiveBandMembership } from '../../../services/bandMembership.js';
import { useCallback, useState } from 'react';
import { SongPublicOverride } from './SongPublicOverride.jsx';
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
  const resourceLabel = '곡';
  return <article><div className="detail-heading"><div><h2>{item.title}</h2><p>{item.artist}</p></div>{item.can_edit && <button className="secondary-btn" onClick={onEdit}>수정</button>}<BandDeleteAction band={band} workspaceKey={workspaceKey} canDelete={item.can_delete} label={resourceLabel} path={bandWorkspacePaths.song(band.id, item.id)} onDeleted={onDeleted} /></div>
    <SongPublicOverride song={song} band={band} api={api} onSaved={savePublicOverride} />
    <dl><dt>상태</dt><dd>{item.status || '-'}</dd><dt>장르</dt><dd>{item.genre || '-'}</dd><dt>메모</dt><dd>{item.memo || '-'}</dd></dl>
    {isActiveBandMembership(band.membership) && <BandUploadInput band={band} songId={item.id} parentVisibility={item.effective_visibility || item.visibility} onMediaComplete={refreshAuthoritativeMedia} />}
    <DetailMediaList detailMedia={detailMedia} emptyMessage="표시할 미디어가 없습니다. 업로드는 준비 중입니다." />
  </article>;
};

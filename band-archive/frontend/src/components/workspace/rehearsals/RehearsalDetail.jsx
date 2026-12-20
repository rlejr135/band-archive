import { DetailHeader } from '../DetailHeader.jsx';
import { SongActions } from '../songs/SongActions.jsx';
import '../songs/SongWorkspace.css';
import { useCallback } from 'react';
import { bandWorkspacePaths } from '../../../services/bandWorkspaceApi.js';
import RehearsalTypeBadge from '../../calendar/RehearsalTypeBadge.jsx';
import { BandDeleteAction } from '../BandDeleteAction.jsx';
import { useWorkspace } from '../WorkspaceContext.jsx';
import { PAGE_SIZE } from '../workspaceReadSupport.js';
import { DetailMediaList } from '../media/DetailMediaList.jsx';
import { useDetailMedia } from '../media/useDetailMedia.js';
import { RehearsalMediaUpload } from './RehearsalMediaUpload.jsx';

export const RehearsalDetail = (props) => {
  const { band, workspaceKey } = useWorkspace();
  return <RehearsalDetailContent key={`rehearsal:${workspaceKey}:${band.id}:${props.item.id}`} {...props} />;
};

const RehearsalDetailContent = ({ item, onEdit, onDeleted }) => {
  const { band, api, workspaceKey } = useWorkspace();
  const mediaPath = useCallback((offset) => bandWorkspacePaths.rehearsalMedia(band.id, item.id, { limit: PAGE_SIZE, offset }), [band.id, item.id]);
  const detailMedia = useDetailMedia({
    api, workspaceKey, resourceId: item.id, mediaPath
  });
  const upload = <RehearsalMediaUpload band={band} item={item} onMediaComplete={detailMedia.refreshAuthoritativeMedia} />;
  return <article className="song-detail">
    <DetailHeader item={item} visibility={item.archive_visibility || item.effective_visibility || item.visibility} onEdit={onEdit}
      badge={<RehearsalTypeBadge type={item.rehearsal_type} />}
      subtitle={[item.date, item.time, item.location].filter(Boolean).join(' · ')}
      extra={<p className="rehearsal-songs"><strong>연결된 곡</strong> {item.songs?.map(song => song.title).join(', ') || '-'}</p>}>
      {item.can_delete && <SongActions label="합주 더보기">
        <BandDeleteAction band={band} workspaceKey={workspaceKey} canDelete={item.can_delete} label="합주"
          path={bandWorkspacePaths.rehearsal(band.id, item.id)} onDeleted={onDeleted} />
      </SongActions>}
    </DetailHeader>
    <DetailMediaList detailMedia={detailMedia} songs={item.songs} upload={upload} />
  </article>;
};

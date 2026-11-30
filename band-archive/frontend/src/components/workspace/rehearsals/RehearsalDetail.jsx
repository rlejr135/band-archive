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
  return <article><div className="detail-heading"><div><h2>{item.title}</h2><p>{`${item.date}${item.time ? ` · ${item.time}` : ''}`}</p></div>{item.can_edit && <button className="secondary-btn" onClick={onEdit}>수정</button>}<BandDeleteAction band={band} workspaceKey={workspaceKey} canDelete={item.can_delete} label="합주" path={bandWorkspacePaths.rehearsal(band.id, item.id)} onDeleted={onDeleted} /></div>
    <dl><dt>합주 유형</dt><dd><RehearsalTypeBadge type={item.rehearsal_type} /></dd><dt>장소</dt><dd>{item.location || '-'}</dd><dt>연결된 곡</dt><dd>{item.songs?.map((song) => song.title).join(', ') || '-'}</dd><dt>메모</dt><dd>{item.memo || '-'}</dd></dl>
    <RehearsalMediaUpload band={band} item={item} onMediaComplete={detailMedia.refreshAuthoritativeMedia} />
    <DetailMediaList detailMedia={detailMedia} />
  </article>;
};

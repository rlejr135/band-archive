import { useState } from 'react';
import { bandWorkspacePaths } from '../../../services/bandWorkspaceApi.js';
import { workspaceMediaFile } from '../../../services/playbackMedia.js';
import MediaPlayer from '../../common/MediaPlayer.jsx';
import { BandDeleteAction } from '../BandDeleteAction.jsx';
import { MediaVisibilityControls } from './MediaVisibilityControls.jsx';
import { MediaEngagement } from '../MediaEngagement.jsx';
import { PracticeComparison } from '../members/PracticeComparison.jsx';

export const PlaybackMedia = ({ media, song, band, api, workspaceKey, onMediaUpdate, onAuthoritativeRefresh, onDeleted, onStale, onPlaybackRefresh, playbackRefreshing }) => {
  const [comparing, setComparing] = useState(false);
  const file = workspaceMediaFile(media);
  const mediaName = media.display_name || `${media.file_type === 'video' ? '영상' : media.file_type === 'audio' ? '음원' : '파일'} #${media.id}`;
  return <section className="workspace-media"><div className="detail-heading"><strong>{mediaName}</strong><BandDeleteAction band={band} workspaceKey={`${workspaceKey}:media:${media.id}`} canDelete={media.can_delete} label="미디어" path={bandWorkspacePaths.media(band.id, media.id)} asynchronous resourceType="media" onDeleted={onDeleted} /></div>
    <MediaVisibilityControls key={`${workspaceKey}:${band.id}:${media.id}`} media={media} band={band} api={api} onSaved={onMediaUpdate} />
    {song && (file.type === 'audio' || file.type === 'video') && (file.url || file.audio_url) &&
      <button className="ui-action-btn" type="button" aria-haspopup="dialog" onClick={() => setComparing(true)}>원곡과 비교</button>}
    {song && comparing ? <PracticeComparison song={song} file={file} onClose={() => setComparing(false)} onRefresh={onPlaybackRefresh} />
      : <MediaPlayer file={file} playbackIdentity={`${workspaceKey}:band:${band.id}:media:${media.id}`} showTitle={false} onPlaybackError={onStale} onRefresh={onPlaybackRefresh} refreshing={playbackRefreshing} />}
    <MediaEngagement band={band} api={api} media={media} workspaceKey={workspaceKey} onMediaUpdate={onMediaUpdate} onAuthoritativeRefresh={onAuthoritativeRefresh} /></section>;
};

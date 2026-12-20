import { useState } from 'react';
import { Link } from 'react-router-dom';
import { bandUiPaths } from '../../../services/bandUiPaths.js';
import { bandWorkspacePaths } from '../../../services/bandWorkspaceApi.js';
import { workspaceMediaFile } from '../../../services/playbackMedia.js';
import MediaPlayer from '../../common/MediaPlayer.jsx';
import { BandDeleteAction } from '../BandDeleteAction.jsx';
import { MediaVisibilityControls } from './MediaVisibilityControls.jsx';
import { MediaRehearsal } from './MediaRehearsal.jsx';
import { MediaEngagement } from '../MediaEngagement.jsx';
import { PracticeComparison } from '../members/PracticeComparison.jsx';
import { SongActions } from '../songs/SongActions.jsx';

export const PlaybackMedia = ({ media, song, trackTitle, band, api, workspaceKey, onMediaUpdate, onAuthoritativeRefresh, onDeleted, onStale, onPlaybackRefresh, playbackRefreshing }) => {
  const [comparing, setComparing] = useState(false);
  const file = workspaceMediaFile(media);
  const rehearsalPath = song && media.rehearsal_date && bandUiPaths.rehearsal(band.slug, media.rehearsal_id);
  const canLink = song && media.can_change_rehearsal === true && media.song_id === song.id;
  const type = file.type === 'video' ? '영상' : file.type === 'audio' ? '음원' : '파일';
  const mediaName = media.display_name || `${type} #${media.id}`;
  const visibility = media.archive_visibility ?? media.effective_visibility ?? media.visibility;
  const remove = <BandDeleteAction band={band} workspaceKey={`${workspaceKey}:media:${media.id}`} canDelete={media.can_delete} label="미디어" path={bandWorkspacePaths.media(band.id, media.id)} asynchronous resourceType="media" onDeleted={onDeleted} />;
  const settings = <MediaVisibilityControls key={`${workspaceKey}:${band.id}:${media.id}`} media={media} band={band} api={api} onSaved={onMediaUpdate} />;
  const player = song && comparing
    ? <PracticeComparison song={song} file={file} onClose={() => setComparing(false)} onRefresh={onPlaybackRefresh} />
    : <MediaPlayer songDetail file={file} playbackIdentity={`${workspaceKey}:band:${band.id}:media:${media.id}`} showTitle={false} onPlaybackError={onStale} onRefresh={onPlaybackRefresh} refreshing={playbackRefreshing} />;
  return <section className="workspace-media">
    <div className="song-track">
      <div className="song-track-heading">
        <div>
          {song && !media.rehearsal_id && <small className="track-unlinked">합주 미연결</small>}
          {rehearsalPath && <Link className="ui-action-btn track-rehearsal" to={rehearsalPath}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/>
            </svg>
            <time dateTime={media.rehearsal_date}>{media.rehearsal_date.replaceAll('-', '.')}</time>
            {media.rehearsal_type === 'LIVE' ? '공연' : '합주'}
          </Link>}
          {trackTitle && <span className="track-song-title">{trackTitle}</span>}
          <strong>{mediaName}</strong>
          <small>
            {visibility === 'MEMBERS' && <><svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="10" width="16" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/></svg>멤버 전용 · </>}
            {visibility === 'PUBLIC' && '공개 · '}{type}
          </small>
        </div>
        {song && (file.type === 'audio' || file.type === 'video') && (file.url || file.audio_url) &&
          <button className="ui-action-btn song-compare" type="button" aria-haspopup="dialog" onClick={() => setComparing(true)}>원곡과 비교</button>}
        {(canLink || media.can_change_visibility || media.can_delete === true) &&
          <SongActions label="미디어 더보기">
            {canLink && <MediaRehearsal key={media.rehearsal_id ?? 'none'} media={media} song={song}
              band={band} api={api} onSaved={onMediaUpdate} onRefresh={onPlaybackRefresh} />}
            {settings}{remove}
          </SongActions>}
      </div>
      {player}
    </div>
    <MediaEngagement songDetail band={band} api={api} media={media} workspaceKey={workspaceKey} onMediaUpdate={onMediaUpdate} onAuthoritativeRefresh={onAuthoritativeRefresh} />
  </section>;
};

import { useWorkspace } from '../WorkspaceContext.jsx';
import { PlaybackMedia } from './PlaybackMedia.jsx';
import './SongMedia.css';

export const DetailMediaList = ({ detailMedia, song, songs, upload, emptyMessage = '표시할 미디어가 없습니다.' }) => {
  const { band, api, workspaceKey } = useWorkspace();
  const { mediaState, loadMedia, refreshAuthoritativeMedia, updateMedia, refreshStale } = detailMedia;
  const { loading, error, pages, pagination } = mediaState;

  let content;
  if (loading && pages.length === 0) {
    content = <p>미디어를 불러오는 중입니다…</p>;
  } else if (error && pages.length === 0) {
    content = <p className="workspace-muted">{error}</p>;
  } else if (!pages.some((page) => page.media.length > 0) && !pagination?.has_more && !error) {
    content = <p className="workspace-muted">{emptyMessage}</p>;
  } else {
    content = <>
      <div className="media-list">
        {pages.flatMap((page) => page.media.map((media) => <PlaybackMedia
          key={media.id}
          media={media}
          song={song}
          trackTitle={songs?.find(item => item.id === media.song_id)?.title}
          band={band}
          api={api}
          workspaceKey={workspaceKey}
          onMediaUpdate={updateMedia}
          onAuthoritativeRefresh={refreshAuthoritativeMedia}
          onDeleted={refreshAuthoritativeMedia}
          onStale={() => refreshStale(page.offset, media.id)}
          onPlaybackRefresh={() => loadMedia(page.offset)}
          playbackRefreshing={loading}
        />))}
      </div>
      {pagination?.has_more && <button type="button" className="secondary-btn" disabled={loading} onClick={() => loadMedia(pagination.next_offset)}>{loading ? '미디어를 불러오는 중…' : '미디어 더 불러오기'}</button>}
      {error && <p className="workspace-muted" role="alert">{error}</p>}
    </>;
  }

  const count = pagination?.total ?? pages.reduce((sum, page) => sum + page.media.length, 0);
  return <div className="song-media">
    <div className="song-media-heading">
      <h3 aria-label="재생 미디어">재생 미디어 {pages.length > 0 && <span>{count}{pagination?.has_more && pagination.total == null && '+'}</span>}</h3>
      {upload}
    </div>
    {content}
  </div>;
};

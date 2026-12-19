import { useWorkspace } from '../WorkspaceContext.jsx';
import { PlaybackMedia } from './PlaybackMedia.jsx';

export const DetailMediaList = ({ detailMedia, song, emptyMessage = '표시할 미디어가 없습니다.' }) => {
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

  return <><h3>{song ? '합주 미디어' : '재생 미디어'}</h3>{content}</>;
};

import { isActiveBandMembership } from '../../../services/bandMembership.js';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { bandWorkspacePaths } from '../../../services/bandWorkspaceApi.js';
import { ErrorState } from '../WorkspaceFeedback.jsx';
import { useWorkspace } from '../WorkspaceContext.jsx';
import { useCollection } from '../useCollection.js';
import { seoulToday, validDay } from '../availabilityState.js';
import { WriteGuidance } from '../WorkspaceWriteGuidance.jsx';
import { useQueryDetail } from '../useQueryDetail.js';
import { SongDetail } from './SongDetail.jsx';
import { SongForm } from './SongForm.jsx';
import './SongWorkspace.css';

const extractDetail = (response) => response?.song;
const mobileQuery = '(max-width: 760px)';

const dateLabel = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', timeZone: 'Asia/Seoul',
});

const RehearsalDates = ({ song, today, popover, setPopover }) => {
  const root = useRef(null);
  const trigger = useRef(null);
  const id = useId();
  const dates = (song.rehearsals || []).filter(({ date, rehearsal_type }) =>
    validDay(date) && date <= today && rehearsal_type !== 'LIVE'
  ).map(({ date }) => date);
  const open = popover?.songId === song.id;
  useEffect(() => {
    if (!open) return;
    const outside = event => { if (!root.current.contains(event.target)) setPopover(null); };
    const escape = event => {
      if (event.key !== 'Escape') return;
      if (root.current.contains(document.activeElement)) trigger.current.focus();
      setPopover(null);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, setPopover]);
  const show = pinned => {
    const { top, bottom } = trigger.current.getBoundingClientRect();
    const below = window.innerHeight - bottom;
    const above = below < 260 && top > below;
    setPopover({ songId: song.id, pinned, above, space: Math.max(80, (above ? top : below) - 12) });
  };
  return <div ref={root} className="song-history"
    onPointerEnter={event => { if (event.pointerType !== 'touch' && !popover?.pinned) show(false); }}
    onPointerLeave={() => { if (open && !popover.pinned && !root.current.contains(document.activeElement)) setPopover(null); }}
    onBlur={event => { if (open && !event.currentTarget.contains(event.relatedTarget)) setPopover(null); }}>
    <button type="button" ref={trigger} className="ui-action-btn song-count"
      aria-expanded={open} aria-controls={open ? id : undefined} aria-describedby={open ? id : undefined}
      onFocus={() => { if (!open) show(false); }}
      onClick={() => { if (open && popover.pinned) setPopover(null); else show(true); }}>
      합주 {dates.length}회
    </button>
    {open && <div id={id} className="song-dates" role="region" aria-label={`${song.title} 합주 날짜`} tabIndex={0}
      style={{ [popover.above ? 'bottom' : 'top']: '100%', maxHeight: Math.min(248, popover.space) }}>
      <strong>합주 날짜</strong>
      {dates.length ? dates.sort().reverse().map((date, index) =>
        <time key={index} dateTime={date}>{dateLabel.format(new Date(date))}</time>
      ) : <p>표시할 합주 기록이 없습니다.</p>}
    </div>}
  </div>;
};

const SongDialog = ({ editing, onClose, children }) => {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="song-dialog" ref={ref} aria-label={editing ? '곡 수정' : '곡 상세'}
    onCancel={(event) => {
      event.preventDefault();
      if (!editing) onClose();
    }}>
    {!editing && <header>
      <strong>곡 상세</strong>
      <button type="button" className="ui-action-btn song-close" aria-label="닫기" onClick={onClose}>
        <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
    </header>}
    <div className="workspace-detail">{children}</div>
  </dialog>;
};

export const SongWorkspace = () => {
  const { band, workspaceKey } = useWorkspace();
  return <SongContentWorkspace key={`${workspaceKey}:${band.id}:songs`} />;
};

const SongContentWorkspace = () => {
  const {
    band,
    workspaceKey
  } = useWorkspace();
  const {
    loading,
    error,
    entries,
    pagination,
    refresh,
    loadMore
  } = useCollection('songs');
  const [searchParams, setSearchParams] = useSearchParams();
  const [selected, setSelected] = useState(null);
  const [popover, setPopover] = useState(null);
  const [formMode, setFormMode] = useState(null);
  const [mobile, setMobile] = useState(() => Boolean(window.matchMedia?.(mobileQuery).matches));
  useEffect(() => {
    // Keep an edit form mounted if the phone rotates while typing.
    if (formMode === 'edit') return;
    const media = window.matchMedia?.(mobileQuery);
    if (!media) return;
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [formMode]);
  const detailParam = 'song';
  const detailValue = searchParams.get(detailParam);
  const queryDetail = useQueryDetail({
    identity: workspaceKey, detailValue,
    pathForId: (id) => bandWorkspacePaths.song(band.id, id),
    extract: extractDetail,
  });
  const member = isActiveBandMembership(band.membership);
  const label = '곡';
  const activeItem = detailValue == null ? selected : !queryDetail.loading ? queryDetail.item : null;
  const clearDetailQuery = () => {
    const next = new URLSearchParams(searchParams);
    next.delete(detailParam);
    ['create', 'date', 'period', 'availability'].forEach(key => next.delete(key));
    setSearchParams(next, {
      replace: true
    });
  };
  const selectEntry = entry => {
    setSelected(entry);
    setFormMode(null);
    if (detailValue != null) clearDetailQuery();
  };
  const startCreate = () => {
    setSelected(null);
    setFormMode('create');
    if (detailValue != null) clearDetailQuery();
  };
  const closeDetail = () => {
    setSelected(null);
    setFormMode(null);
    if (detailValue != null) clearDetailQuery();
  };
  const finishEdit = () => {
    setFormMode(null);
    setSelected(null);
    if (detailValue != null || searchParams.has('create')) clearDetailQuery();
    refresh();
  };
  const cancelEdit = () => {
    setFormMode(null);
    if (searchParams.has('create')) {
      clearDetailQuery();
      refresh();
    }
  };
  const today = seoulToday();
  const detail = formMode
    ? <SongForm key={formMode === 'edit' ? activeItem?.id : 'new'} item={formMode === 'edit' ? activeItem : null} onDone={finishEdit} onCancel={cancelEdit} />
    : queryDetail.loading ? <p aria-live="polite">곡 정보를 불러오는 중입니다…</p>
    : queryDetail.error ? <ErrorState message={queryDetail.error} />
    : activeItem ? <SongDetail item={activeItem} onEdit={() => setFormMode('edit')} onDeleted={finishEdit} />
    : !mobile && <p className="workspace-placeholder">곡을 선택하면 상세 정보와 재생 미디어를 볼 수 있습니다.</p>;
  return <section className="workspace-page content-workspace song-workspace" aria-labelledby="songs-title">
    <div className="workspace-page-heading">
      <div><h1 id="songs-title">{label} 목록</h1><p>{member ? '최근 등록한 곡부터 표시합니다.' : '공개된 곡만 최신 등록순으로 표시합니다.'}</p></div>
      {member && <button className="primary-btn" onClick={startCreate}>{label} 추가</button>}
    </div>
    {!member && <WriteGuidance />}
    {loading && entries.length === 0 ? <p aria-live="polite">곡을 불러오는 중입니다…</p>
      : error ? <ErrorState message={error} retry={refresh} />
      : entries.length === 0 && !formMode && detailValue == null ? <div className="workspace-empty">
        <p>표시할 곡이 없습니다.</p>{member && <button className="secondary-btn" onClick={startCreate}>첫 곡 추가</button>}
      </div>
      : <div className="workspace-grid">
        <div className="workspace-list">
          <ul>{entries.map(entry => <li key={entry.id} className="song-card">
            <button className={`workspace-row song-list-row${activeItem?.id === entry.id ? ' selected' : ''}`}
              aria-haspopup={mobile ? 'dialog' : undefined} onClick={() => selectEntry(entry)}>
              <strong>{entry.title}</strong>
              <span>{entry.artist}</span>
              <small>{entry.effective_visibility === 'MEMBERS' ? '멤버 전용' : '공개'}{entry.status && ` · ${entry.status}`}</small>
            </button>
            <RehearsalDates song={entry} today={today} popover={popover} setPopover={setPopover} />
          </li>)}</ul>
          {pagination?.has_more && <button className="secondary-btn" disabled={loading} onClick={loadMore}>{loading ? '불러오는 중…' : '더 불러오기'}</button>}
        </div>
        {detail && (mobile && formMode !== 'create'
          ? <SongDialog editing={formMode === 'edit'} onClose={closeDetail}>{detail}</SongDialog>
          : <div className="workspace-detail">{detail}</div>)}
      </div>}
  </section>;
};

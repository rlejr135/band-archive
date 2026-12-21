import { useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { isActiveBandMembership } from '../../services/bandMembership.js';
import { bandWorkspacePaths } from '../../services/bandWorkspaceApi.js';
import { DetailDialog } from './DetailDialog.jsx';
import { ErrorState } from './WorkspaceFeedback.jsx';
import { useWorkspace } from './WorkspaceContext.jsx';
import { useCollection } from './useCollection.js';
import { WriteGuidance } from './WorkspaceWriteGuidance.jsx';
import { useQueryDetail } from './useQueryDetail.js';
import { seoulToday } from './availabilityState.js';

const mobileQuery = '(max-width: 760px)';
const extractSong = response => response?.song;
const extractRehearsal = response => response?.rehearsal;

export function ContentWorkspace(props) {
  const { kind, Form, Detail, CreateDialog, renderMeta, renderExtra } = props;
  const { band, workspaceKey } = useWorkspace();
  const song = kind === 'song';
  const label = song ? '곡' : '합주';
  const titleId = `${kind}s-title`;
  const member = isActiveBandMembership(band.membership);
  const { loading, error, entries, pagination, refresh, loadMore } = useCollection(`${kind}s`);
  const [searchParams, setSearchParams] = useSearchParams();
  const [selected, setSelected] = useState(null);
  const [formMode, setFormMode] = useState(() =>
    !song && member && searchParams.get('create') === '1' ? 'create' : null);
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.(mobileQuery).matches));
  const [createInDialog, setCreateInDialog] = useState(mobile);
  const createTrigger = useRef(null);
  const headerCreate = useRef(null);
  const detailPanelId = useId();
  const detailValue = searchParams.get(kind);
  const queryDetail = useQueryDetail({
    identity: workspaceKey, detailValue,
    pathForId: id => bandWorkspacePaths[kind](band.id, id),
    extract: song ? extractSong : extractRehearsal,
  });
  const activeItem = detailValue == null ? selected : !queryDetail.loading ? queryDetail.item : null;
  const editing = formMode === 'edit';
  const createDialogOpen = CreateDialog && formMode === 'create' && createInDialog;
  const showDialog = mobile && formMode !== 'create' && (song || activeItem != null || detailValue != null);

  // Keep the song edit form mounted when rotating a phone.
  const freezeLayout = song && editing;
  useEffect(() => {
    if (freezeLayout) return;
    const media = window.matchMedia?.(mobileQuery);
    if (!media) return;
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [freezeLayout]);
  useEffect(() => {
    if (!song && !mobile && detailValue && !loading && (activeItem || queryDetail.error)) {
      document.getElementById(detailPanelId)?.scrollIntoView?.({ block: 'start' });
    }
  }, [song, mobile, detailValue, loading, activeItem, queryDetail.error, detailPanelId]);

  const clearDetailQuery = () => {
    const next = new URLSearchParams(searchParams);
    [kind, 'create', 'date', 'period', 'availability'].forEach(key => next.delete(key));
    setSearchParams(next, { replace: true });
  };
  const selectEntry = entry => {
    setSelected(entry);
    setFormMode(null);
    if (detailValue != null) clearDetailQuery();
  };
  const startCreate = event => {
    createTrigger.current = event.currentTarget;
    setCreateInDialog(mobile);
    setSelected(null);
    setFormMode('create');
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
  const deleteActive = () => { selectEntry(null); refresh(); };
  const detail = formMode && !createDialogOpen
    ? <Form key={editing ? activeItem?.id : 'new'} item={editing ? activeItem : null} onDone={finishEdit} onCancel={cancelEdit} />
    : queryDetail.loading ? <p aria-live="polite">{label} 정보를 불러오는 중입니다…</p>
    : queryDetail.error ? <ErrorState message={queryDetail.error} />
    : activeItem ? <Detail item={activeItem} onEdit={() => setFormMode('edit')} onDeleted={song ? finishEdit : deleteActive} />
    : !mobile && <p className="workspace-placeholder">{song ? '곡' : '항목'}을 선택하면 상세 정보와 재생 미디어를 볼 수 있습니다.</p>;
  const today = song ? seoulToday() : null;
  const description = song
    ? (member ? '최근 등록한 곡부터 표시합니다.' : '공개된 곡만 최신 등록순으로 표시합니다.')
    : (member ? '합주을 관리하고 재생 미디어를 확인하세요.' : '공개된 합주만 표시합니다.');
  return <section className={`workspace-page content-workspace ${kind}-workspace`} aria-labelledby={titleId}>
    <div className="workspace-page-heading">
      <div><h1 id={titleId}>{label} 목록</h1><p>{description}</p></div>
      {member && (song || !editing) && <button ref={headerCreate} className="primary-btn" onClick={startCreate}>{label} 추가</button>}
    </div>
    {!member && <WriteGuidance />}
    {loading && entries.length === 0 ? <p aria-live="polite">{label}을 불러오는 중입니다…</p>
      : error ? <ErrorState message={error} retry={refresh} />
      : entries.length === 0 && !formMode && detailValue == null ? <div className="workspace-empty">
        <p>표시할 {label}이 없습니다.</p>{member && <button className="secondary-btn" onClick={startCreate}>첫 {label} 추가</button>}
      </div>
      : <div className="workspace-grid">
        <div className="workspace-list">
          <ul>{entries.map(entry => {
            const active = activeItem?.id === entry.id;
            return <li key={entry.id} className={song ? 'song-card' : undefined}>
              <button className={`workspace-row${song ? ' song-list-row' : ''}${active ? ' selected' : ''}`}
                aria-haspopup={mobile ? 'dialog' : undefined}
                aria-expanded={!song && !mobile ? active : undefined}
                aria-controls={!song && !mobile && active ? detailPanelId : undefined}
                onClick={() => selectEntry(entry)}>
                <strong>{entry.title}</strong>
                {renderMeta(entry, entry.effective_visibility === 'MEMBERS' ? '멤버 전용' : '공개')}
              </button>
              {renderExtra?.(entry, today)}
            </li>;
          })}</ul>
          {pagination?.has_more && <button className="secondary-btn" disabled={loading} onClick={loadMore}>{loading ? '불러오는 중…' : '더 불러오기'}</button>}
        </div>
        {detail && (showDialog
          ? <DetailDialog label={label} editing={editing} onClose={() => selectEntry(null)}>{detail}</DetailDialog>
          : <div className="workspace-detail" id={song ? undefined : detailPanelId}
              role={song ? undefined : 'region'} aria-label={song ? undefined : '합주 상세'}>{detail}</div>)}
      </div>}
    {createDialogOpen && <CreateDialog onDone={finishEdit} onCancel={cancelEdit}
      returnFocusRef={createTrigger} fallbackFocusRef={headerCreate} />}
  </section>;
}

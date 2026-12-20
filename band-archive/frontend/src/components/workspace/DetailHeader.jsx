export function DetailHeader({ item, visibility, badge, subtitle, extra, onEdit, children }) {
  return (
    <div className="song-info">
      <div className="song-meta">
        {badge}
        {visibility === 'MEMBERS' && <span>
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/></svg>
          멤버 전용
        </span>}
        {visibility === 'PUBLIC' && <span>{item.public_override ? '개별 공개' : '공개'}</span>}
      </div>
      <div className="song-heading">
        <div>
          <h2>{item.title}</h2>
          <p>{subtitle}</p>
        </div>
        {item.can_edit && <button type="button" className="ui-action-btn song-edit" aria-label="수정" onClick={onEdit}>
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16 13-13a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-6 2zM14 6l4 4"/></svg>
          <span>수정</span>
        </button>}
        {children}
      </div>
      {extra}
      {item.memo && <p className="song-memo">
        <svg width="17" height="17" viewBox="0 0 24 24" aria-label="메모" role="img">
          <rect x="5" y="3" width="15" height="18" rx="2"/><path d="M3 7h4m-4 5h4m-4 5h4m3-9h6m-6 4h5"/>
        </svg>{item.memo}
      </p>}
    </div>
  );
}

import { useLayoutEffect, useRef } from 'react';

export const DetailDialog = ({ label, editing, onClose, children }) => {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="song-dialog" ref={ref} aria-label={`${label} ${editing ? '수정' : '상세'}`}
    onCancel={(event) => {
      event.preventDefault();
      if (!editing) onClose();
    }}>
    {!editing && <header>
      <strong>{label} 상세</strong>
      <button type="button" className="ui-action-btn song-close" aria-label="닫기" onClick={onClose}>
        <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
    </header>}
    <div className="workspace-detail">{children}</div>
  </dialog>;
};

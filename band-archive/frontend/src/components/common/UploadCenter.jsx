import React, { useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UploadContext } from '../../context/UploadContext';
import { canCheckProcessingStatus } from '../../services/bandUploadTaskStore.js';
import { getUploadStatusLabel, isUploadCancellable, isUploadInProgress } from '../../services/uploadPresentation';
import { uploadTargetPath } from '../../services/bandUiPaths.js';
import './UploadCenter.css';

const UploadCenter = () => {
  const queue = useContext(UploadContext);
  const { tasks = [], cancel = () => {}, retryTask = async () => {}, clearHistory = () => {}, checkProcessingStatus } = queue || {};
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const closeRef = useRef(null);
  const dialogRef = useRef(null);
  const navigate = useNavigate();
  const activeCount = tasks.filter((task) => isUploadInProgress(task.status)).length;

  const close = () => { setOpen(false); requestAnimationFrame(() => triggerRef.current?.focus()); };
  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const keydown = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      const focusable = [...(dialogRef.current?.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') || [])]
        .filter((element) => !element.hasAttribute('hidden'));
      if (focusable.length === 0) { event.preventDefault(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [open]);

  const goToTarget = (task) => {
    const path = uploadTargetPath(task);
    if (!path) return;
    navigate(path);
    close();
  };

  return <>
    <button ref={triggerRef} type="button" className="nav-btn upload-center-trigger" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open}>
      ⬆️ 업로드함{activeCount > 0 && <span className="upload-center-count" aria-label={`진행 중 ${activeCount}개`}>{activeCount}</span>}
    </button>
    {open && <div className="upload-center-backdrop" onMouseDown={close}>
      <section ref={dialogRef} className="upload-center-dialog" role="dialog" aria-modal="true" aria-labelledby="upload-center-title" onMouseDown={(event) => event.stopPropagation()}>
        <header><div><h2 id="upload-center-title">영상·음원 업로드함</h2><p>웹에서 파일을 보내는 중에 새로고침하면 전송이 끊길 수 있습니다. 서버에 등록된 영상의 음원 추출 상태는 다시 열어도 확인할 수 있습니다.</p></div><button ref={closeRef} type="button" onClick={close} aria-label="업로드함 닫기">×</button></header>
        {tasks.length === 0 ? <div className="upload-center-empty">진행하거나 최근 완료된 업로드가 없습니다.</div> : <ul className="upload-center-list">
          {tasks.slice().reverse().map((task) => {
            const canCheck = canCheckProcessingStatus(task);
            return <li key={task.id} className={`upload-center-item ${task.status}`}>
              <div className="upload-center-main">
                <strong>{task.name}</strong>
                <span>{task.bandName ? `${task.bandName} · ${task.targetLabel}` : task.targetLabel}</span>
                <span>{getUploadStatusLabel(task.status, task.progress, 'queue', Boolean(task.mediaId))}</span>
                {task.status === 'uploading' && <progress value={task.progress || 0} max="100" aria-label={`${task.name} 업로드 ${task.progress || 0}%`} />}
                {canCheck && task.processingCheckDelayed && !task.error && <span>음원 추출에 시간이 걸리고 있습니다.</span>}
                {task.error && <span className="upload-center-error">{task.error}</span>}
              </div>
              <div className="upload-center-actions">
                {isUploadCancellable(task.status) && !canCheck && <button type="button" onClick={() => cancel(task.id)}>취소</button>}
                {canCheck && checkProcessingStatus && <button type="button" disabled={task.checkingProcessing} onClick={() => checkProcessingStatus(task.id)}>상태 다시 확인</button>}
                {['failed', 'processing_failed'].includes(task.status) && !task.retryUnavailable && <button type="button" onClick={() => retryTask(task.id)}>재시도</button>}
                {task.mediaId && <button type="button" disabled={!uploadTargetPath(task)} onClick={() => goToTarget(task)}>대상 열기</button>}
              </div>
            </li>;
          })}
        </ul>}
        {tasks.some((task) => !isUploadInProgress(task.status)) && <button type="button" className="upload-center-clear" onClick={clearHistory}>완료·실패 기록 지우기</button>}
      </section>
    </div>}
  </>;
};

export default UploadCenter;

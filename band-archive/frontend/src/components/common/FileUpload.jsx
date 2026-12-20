import React, { useState, useCallback, useId, useEffect, useMemo, useRef } from 'react';
import useMediaUpload from '../../hooks/useMediaUpload';
import { getUploadStatusLabel, isUploadCancellable } from '../../services/uploadPresentation';
import { mergeNativeUploadState, nativeTargetMatches } from '../../services/nativeUploadQueue';
import { useAuth } from '../../context/AuthContext.jsx';
import { UploadReview } from './UploadReview.jsx';
import './FileUpload.css';

const FileUploadSession = ({
  songId,
  songs,
  rehearsals,
  rehearsalId,
  memberId,
  band,
  parentVisibility,
  onMediaComplete,
  onUpload,
  compact = false,
  accept = "audio/*,video/*,image/*,.pdf,.mp3,.wav,.ogg,.m4a,.aac,.flac,.mp4,.webm,.mov,.avi,.mkv,.png,.jpg,.jpeg,.gif,.webp",
  multiple = true 
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({});
  const [staged, setStaged] = useState([]);
  const live = useRef(true); const starting = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const { uploadBatch, cancel, cancelByNativeId, transport, nativePending, subscribeMediaCompletion } = useMediaUpload();
  const inputId = useId();
  const chooseRehearsal = Boolean(songId && rehearsals && !rehearsalId);
  const nativeTarget = useMemo(() => ({
    ...(memberId ? { memberId } : chooseRehearsal ? { songId } : { songId, rehearsalId }),
    bandId: band?.id,
  }), [band?.id, chooseRehearsal, memberId, rehearsalId, songId]);
  const onMediaCompleteRef = useRef(onMediaComplete);

  useEffect(() => { onMediaCompleteRef.current = onMediaComplete; }, [onMediaComplete]);
  useEffect(() => subscribeMediaCompletion(nativeTarget, (event) => {
    if (event.media) onMediaCompleteRef.current?.(event.media);
    // A retained completion means this surface mounted after native ACK. Its
    // owner can refresh once without needing the raw queue item to survive.
    if (event.prior?.length) onMediaCompleteRef.current?.(event.prior.at(-1).media);
  }), [nativeTarget, subscribeMediaCompletion]);

  useEffect(() => {
    const matching = nativePending.filter((item) => nativeTargetMatches(item,nativeTarget));
    setUploadProgress((previous) => mergeNativeUploadState(previous, matching, (item) => ({
      name: item.name || '업로드 파일', progress: item.progress || 0, status: item.state, error: item.error, nativeId: item.id,
    })));
  }, [nativePending, nativeTarget]);

  const handleDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleFiles = useCallback((files) => {
    if (starting.current) return;
    setStaged(Array.from(files).slice(0, multiple ? undefined : 1).map((file) => ({
      file, id: globalThis.crypto.randomUUID(), songId: songs?.length === 1 ? songs[0].id : undefined,
    })));
  }, [multiple, songs]);
  const assignSong = (fileIds, value) => {
    const targets = new Set(fileIds);
    const assignedSongId = Number(value);
    setStaged((previous) => previous.map((entry) => targets.has(entry.id) ? { ...entry, songId: assignedSongId } : entry));
  };
  const startFiles = async ({ uploadPolicy, selectedRehearsalId }) => {
    if (starting.current || !staged.length || !live.current) return;
    starting.current = true;
    const selected = staged; setStaged([]);
    const patch = (id, value) => { if (live.current) setUploadProgress((previous) => ({ ...previous, [id]: { ...previous[id], ...value } })); };
    const optionsFor = ({ id, file, songId: assignedSongId }) => ({ key: id, file, songId: assignedSongId ?? songId, rehearsalId: rehearsalId ?? selectedRehearsalId, memberId, band, uploadPolicy,
      onProgress: (loaded, total) => patch(id, { status: 'uploading', progress: total ? Math.round(loaded / total * 100) : 0 }),
      onStatus: (status, mediaState) => patch(id, { status, error: mediaState?.error }),
    });
    selected.forEach(({ id, file }) => patch(id, { name: file.name, status: 'pending', progress: 0, nativeId: file.id || null }));
    try {
      if (onUpload) {
        for (const entry of selected) {
          if (!live.current) break;
          try {
            const media = await onUpload(entry.file, (percent) => patch(entry.id, { status: 'uploading', progress: percent }), { uploadPolicy, isCurrent: () => live.current });
            patch(entry.id, { status: 'completed', progress: 100, error: media?.error });
          } catch (error) { patch(entry.id, { status: error.name === 'AbortError' ? 'cancelled' : 'failed', error: error.message }); }
        }
      } else {
        const results = await uploadBatch({ items: selected.map((entry) => ({ id: entry.id, options: optionsFor(entry) })) });
        results.forEach((result) => patch(result.id, result.error ? { status: result.error.name === 'AbortError' ? 'cancelled' : 'failed', error: result.error.message } : { status: result.media?.transcoding_status === 'failed' ? 'processing_failed' : 'completed', progress: 100, error: result.media?.processing_error || result.media?.error }));
      }
    } catch (error) {
      selected.forEach(({ id }) => patch(id, { status: error.name === 'AbortError' ? 'cancelled' : 'failed', error: '업로드를 시작하지 못했습니다. 현재 권한과 안내를 확인해 주세요.' }));
    } finally { starting.current = false; }
  };

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    handleFiles(Array.from(e.dataTransfer.files));
  }, [handleFiles]);

  const handleFileInput = (e) => {
    handleFiles(Array.from(e.target.files));
    e.target.value = '';
  };

  const chooseFiles = useCallback(async () => {
    if (transport.kind === 'native' && !onUpload) {
      try {
        await transport.requestNotificationPermission?.();
        const selected = await transport.pickFiles({ multiple });
        if (selected?.files?.length) handleFiles(selected.files);
      } catch (error) {
        const fileId = `picker-${Date.now()}`;
        setUploadProgress(prev => ({ ...prev, [fileId]: { name: '파일 선택', progress: 0, status: 'failed', error: error.message } }));
      }
      return;
    }
    document.getElementById(inputId).click();
  }, [handleFiles, inputId, multiple, onUpload, transport]);

  const hasActiveUploads = Object.keys(uploadProgress).length > 0;
  const dropProps = {
    onDragEnter: handleDragEnter, onDragOver: handleDragOver,
    onDragLeave: handleDragLeave, onDrop: handleDrop, onClick: chooseFiles,
  };
  const fileInput = <input id={inputId} type="file" accept={accept} multiple={multiple}
    onChange={handleFileInput} className="file-input-hidden" style={{ display: 'none' }} />;
  const sizeHint = '영상 최대 1GiB · 100MiB 이상은 분할 업로드';
  const iosHint = 'iOS에서 영상 선택 시 변환에 시간이 걸릴 수 있습니다';

  return (
    <div className={compact ? 'file-upload-container compact' : 'file-upload-container'}>
      {compact ? <>
        <button type="button" className={`primary-btn upload-trigger${isDragging ? ' dragging' : ''}`}
          aria-label="영상·음원 업로드" title={`파일을 드래그하여 놓거나 클릭하여 선택하세요. ${sizeHint}. ${iosHint}.`}
          {...dropProps}>
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 15V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
          </svg>
          업로드
        </button>
        {fileInput}
        {staged.length > 0 && <p className="upload-hint">{sizeHint}<br />{iosHint}</p>}
      </> : <div
        className={`drop-zone ${isDragging ? 'dragging' : ''}`}
        {...dropProps}
        role="button"
        tabIndex="0"
        onKeyDown={(e) => e.key === 'Enter' && chooseFiles()}
      >
        <div className="drop-zone-content">
          <div className="upload-icon">📁</div>
          <p className="upload-text">
            파일을 드래그하여 놓거나 클릭하여 선택하세요
          </p>
          <p className="upload-hint">{sizeHint}</p>
          <p className="upload-hint-ios">{iosHint}</p>
        </div>
        {fileInput}
      </div>}

      {staged.length > 0 && <UploadReview files={staged} band={band} parentVisibility={parentVisibility}
        rehearsals={chooseRehearsal ? rehearsals : undefined}
        songs={songs} onAssignSong={assignSong}
        targetLabel={songs ? `합주 #${rehearsalId}` : memberId ? `개인 연습 기록 #${memberId}` : songId ? `곡 #${songId}${rehearsalId ? ` · 합주 #${rehearsalId}` : ''}` : '갤러리'}
        onExclude={(id) => setStaged((previous) => previous.filter((entry) => entry.id !== id))}
        onCancel={() => setStaged([])} onStart={startFiles} />}

      {hasActiveUploads && (
        <div className="upload-progress-list">
          {Object.entries(uploadProgress).map(([fileId, item]) => (
            <div key={fileId} className="progress-item">
              <div className="progress-main">
                <span className="progress-filename">{item.name}</span>
                <span className="progress-status">{getUploadStatusLabel(item.status, item.progress, 'file')}{item.status === 'uploading' ? ` (${item.progress}%)` : ''}</span>
                {item.status === 'uploading' && <div className="progress-bar"><div className="progress-fill" style={{ width: `${item.progress}%` }} /></div>}
                {item.error && <span className="progress-error">{item.error}</span>}
              </div>
              {!onUpload && isUploadCancellable(item.status) && <button type="button" className="upload-cancel" onClick={() => (item.nativeId ? cancelByNativeId(item.nativeId, nativeTarget) : cancel(fileId))}>취소</button>}
              {!onUpload && item.status === 'retry_wait' && <button type="button" className="upload-cancel" onClick={() => (transport.retry || transport.resume)?.({ id: fileId })}>재시도</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const FileUpload = (props) => {
  const { user, authGeneration = 0 } = useAuth();
  return <FileUploadSession key={`${user?.id || 'anonymous'}:${authGeneration}:${props.band?.id || ''}:${props.songId || ''}:${props.rehearsalId || ''}:${props.memberId || ''}`} {...props} />;
};
export default FileUpload;

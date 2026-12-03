const STATUS_LABELS = {
  pending: '준비',
  preparing: '준비 중',
  queued: '대기 중',
  retry_wait: '재시도 대기',
  completing: '완료 처리 중',
  processing: '음원 추출 중',
  processing_failed: '음원 추출 실패',
  auth_required: '로그인이 필요합니다',
  completed: '완료',
  failed: '실패',
  cancelled: '취소됨',
};

const FILE_UPLOAD_STATUS_LABELS = {
  ...STATUS_LABELS,
  uploading: '업로드 중',
  retry_wait: '재시도 대기 중',
  completing: '업로드 완료 처리 중',
  completed: '업로드 완료',
};

export const getUploadStatusLabel = (status, progress = 0, variant = 'queue', registered = false) => {
  if (variant === 'file') return FILE_UPLOAD_STATUS_LABELS[status];
  if (registered && status === 'queued') return '업로드 완료 · 음원 추출 대기';
  if (registered && status === 'processing') return '업로드 완료 · 음원 추출 중';
  if (registered && status === 'processing_failed') return '영상 업로드 완료 · 음원 추출 실패';
  return status === 'uploading' ? `업로드 ${progress}%` : STATUS_LABELS[status];
};

export const isUploadInProgress = (status) => (
  ['preparing', 'queued', 'uploading', 'retry_wait', 'completing', 'processing', 'auth_required'].includes(status)
);

export const isUploadCancellable = isUploadInProgress;

export const isUploadTerminal = (status) => ['failed', 'cancelled'].includes(status);

export const isUploadCompleted = (status) => status === 'completed';

export const isUploadRetryable = (status) => status === 'failed';

export const isAudioProcessingRetryable = (status) => status === 'processing_failed';

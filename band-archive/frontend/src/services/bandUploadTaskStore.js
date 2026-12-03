const storageKey = (userId) => `band-archive.upload-tasks.v2:${userId || 'anonymous'}`;
const active = new Set(['preparing', 'queued', 'uploading', 'retry_wait', 'completing', 'processing']);
const restartMessage = '브라우저를 새로고침해 이전 업로드 파일을 복원할 수 없습니다. 원래 밴드에서 파일을 다시 선택해 주세요.';
const legacyMessage = '이전 버전 업로드 작업에는 밴드 정보가 없습니다. 현재 밴드로 재전송하지 않았습니다. 원래 파일을 다시 선택해 주세요.';

const browserTask = (task) => !task?.native && !task?.nativeId;
const validId = (value) => (
  (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value)))
  && Number.isSafeInteger(Number(value)) && Number(value) > 0
);
const absentId = (value) => value == null || value === '';
const hasValidProcessingTarget = (task) => {
  const { bandId, mediaId, target } = task;
  if (!validId(bandId) || !validId(mediaId) || !validId(target?.bandId) || Number(target.bandId) !== Number(bandId)) return false;
  return absentId(target.memberId)
    ? validId(target.songId) && (absentId(target.rehearsalId) || validId(target.rehearsalId))
    : validId(target.memberId) && absentId(target.songId) && absentId(target.rehearsalId);
};

export const canCheckProcessingStatus = (task) => Boolean(
  task && browserTask(task) && ['queued', 'pending', 'processing'].includes(task.status) && hasValidProcessingTarget(task)
);

const safeStorage = () => {
  try { return window.localStorage; } catch { return null; }
};

export const restoreBandUploadTasks = (userId) => {
  const storage = safeStorage();
  if (!storage) return [];
  try {
    const parsed = JSON.parse(storage.getItem(storageKey(userId)) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.map((task) => {
      if (!task?.bandId) return { ...task, file: undefined, retryUnavailable: true, status: 'failed', error: legacyMessage, legacyUnscoped: true };
      const previouslyInterrupted = task.status === 'failed' && task.error === restartMessage && task.retryUnavailable === true;
      const savedStatus = previouslyInterrupted ? 'queued' : task.status;
      if (userId && canCheckProcessingStatus({ ...task, status: savedStatus })) {
        return {
          ...task, file: undefined, checkingProcessing: false, status: savedStatus === 'pending' ? 'queued' : savedStatus, progress: 100,
          ...(previouslyInterrupted ? { error: null, retryUnavailable: false } : {}),
        };
      }
      if (active.has(task.status) || (browserTask(task) && task.status === 'pending')) {
        return { ...task, file: undefined, retryUnavailable: true, status: 'failed', error: restartMessage };
      }
      return { ...task, file: undefined };
    });
  } catch { return []; }
};

export const persistBandUploadTasks = (userId, tasks) => {
  const storage = safeStorage();
  if (!storage) return;
  const historyStart = Math.max(0, tasks.length - 40);
  const serializable = tasks.filter((task, index) => index >= historyStart || canCheckProcessingStatus(task)).map((task) => {
    const next = { ...task };
    delete next.file;
    delete next.checkingProcessing;
    return next;
  });
  try { storage.setItem(storageKey(userId), JSON.stringify(serializable)); } catch { /* quota/storage disabled */ }
};

export const bandUploadTaskMessages = Object.freeze({ restartMessage, legacyMessage });

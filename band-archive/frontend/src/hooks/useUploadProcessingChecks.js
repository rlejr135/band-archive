import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { createAuthenticatedApiClient } from '../services/authApiClient.js';
import { canCheckProcessingStatus } from '../services/bandUploadTaskStore.js';
import { bandWorkspacePaths } from '../services/bandWorkspaceApi.js';

const FAST_POLL_MS = 2_000;
const SLOW_POLL_MS = 15_000;
const SLOW_AFTER_MS = 30_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_FAILURES = 3;

const stopCheck = (check) => {
  clearTimeout(check.timer);
  check.controller?.abort();
};

export const useUploadProcessingChecks = ({ tasks, userId, updateTask, publishCompletion }) => {
  const { getAccessToken, refreshSession } = useAuth();
  const api = useMemo(() => createAuthenticatedApiClient({ getAccessToken, refreshSession }), [getAccessToken, refreshSession]);
  const checks = useRef(new Map());

  useLayoutEffect(() => {
    const running = checks.current;
    return () => {
      running.forEach(stopCheck);
      running.clear();
    };
  }, [api, userId]);

  const startCheck = useCallback((task, manual = false) => {
    const { id, target, bandId, mediaId } = task;
    const running = checks.current;
    const existing = running.get(id);
    if (existing && !manual) return;

    const check = existing ?? {
      startedAt: task.processingCheckStartedAt ?? task.updatedAt ?? Date.now(),
      failures: 0,
      status: task.status,
      error: task.error,
      delayed: task.processingCheckDelayed,
      checking: false,
    };
    running.set(id, check);
    if (manual) {
      check.failures = 0;
      if (!check.checking) {
        check.checking = true;
        updateTask(id, { checkingProcessing: true });
      }
    }
    if (check.controller) return;
    clearTimeout(check.timer);

    const path = target.memberId
      ? bandWorkspacePaths.personalLogProcessing(bandId, mediaId)
      : `${bandWorkspacePaths.media(bandId, mediaId)}/processing`;
    const current = () => running.get(id) === check;
    const report = (status, error, delayed, extra = {}) => {
      if (check.checking || check.status !== status || check.error !== error || check.delayed !== delayed) {
        updateTask(id, { ...extra, status, error, processingCheckDelayed: delayed, checkingProcessing: false });
      }
      Object.assign(check, { status, error, delayed, checking: false });
    };
    const read = async () => {
      const controller = new AbortController();
      check.controller = controller;
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      let nextDelay;
      try {
        const aborted = new Promise((_resolve, reject) => {
          controller.signal.addEventListener('abort', () => reject(new Error('Upload processing status request aborted')), { once: true });
        });
        const { processing } = await Promise.race([
          aborted,
          api.requestJson(path, { signal: controller.signal, cache: 'no-store' }),
        ]);
        if (!current()) return;
        const status = processing?.status;
        if (!Number.isSafeInteger(processing?.id) || processing.id !== Number(mediaId)) {
          throw new Error('Upload processing status has an unexpected media ID');
        }
        if (status === 'failed') {
          report('processing_failed', null, false, { retryUnavailable: true });
        } else if (status === 'completed' || status === 'not_required') {
          report('completed', null, false);
          publishCompletion(target, { id: Number(mediaId), transcoding_status: status });
        } else if (['pending', 'queued', 'processing'].includes(status)) {
          check.failures = 0;
          const delayed = Date.now() - check.startedAt >= SLOW_AFTER_MS;
          report(status === 'pending' ? 'queued' : status, null, delayed);
          nextDelay = delayed ? SLOW_POLL_MS : FAST_POLL_MS;
        } else {
          throw new Error('Upload processing status is unknown');
        }
      } catch (error) {
        if (!current()) return;
        check.failures += 1;
        const denied = [401, 403, 404].includes(error?.status);
        report(check.status, denied
          ? '현재 계정으로 음원 처리 상태를 확인할 수 없습니다.'
          : '음원 처리 상태를 확인하지 못했습니다. 상태를 다시 확인해 주세요.', true);
        if (!denied && check.failures < MAX_FAILURES) nextDelay = SLOW_POLL_MS;
      } finally {
        clearTimeout(timeout);
        check.controller = null;
      }
      if (current() && nextDelay !== undefined) check.timer = setTimeout(read, nextDelay);
    };
    check.timer = setTimeout(read, 0);
  }, [api, publishCompletion, updateTask]);

  useEffect(() => {
    const eligible = new Map(tasks.filter(canCheckProcessingStatus).map((task) => [task.id, task]));
    checks.current.forEach((check, id) => {
      if (!userId || !eligible.has(id)) {
        checks.current.delete(id);
        stopCheck(check);
      }
    });
    if (userId) eligible.forEach((task) => startCheck(task));
  }, [startCheck, tasks, userId]);

  return useCallback((id) => {
    const task = tasks.find((entry) => entry.id === id);
    if (userId && canCheckProcessingStatus(task)) startCheck(task, true);
  }, [startCheck, tasks, userId]);
};

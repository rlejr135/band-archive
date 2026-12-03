import assert from 'node:assert/strict';
import test from 'node:test';
import { getUploadStatusLabel, isUploadCancellable, isUploadTerminal } from './uploadPresentation.js';

test('upload presentation keeps every shared status label and progress format stable', () => {
  assert.equal(getUploadStatusLabel('pending'), '준비');
  assert.equal(getUploadStatusLabel('uploading', 42), '업로드 42%');
  assert.equal(getUploadStatusLabel('completed', 0, 'file'), '업로드 완료');
  assert.equal(getUploadStatusLabel('processing'), '음원 추출 중');
  assert.equal(getUploadStatusLabel('auth_required'), '로그인이 필요합니다');
  assert.equal(getUploadStatusLabel('completed'), '완료');
});

test('registered media distinguishes an uploaded file from its audio processing state', () => {
  assert.equal(getUploadStatusLabel('queued'), '대기 중');
  assert.equal(getUploadStatusLabel('queued', 100, 'queue', true), '업로드 완료 · 음원 추출 대기');
  assert.equal(getUploadStatusLabel('processing', 100, 'queue', true), '업로드 완료 · 음원 추출 중');
  assert.equal(getUploadStatusLabel('processing_failed', 100, 'queue', true), '영상 업로드 완료 · 음원 추출 실패');
});

test('upload presentation distinguishes cancellable and terminal states', () => {
  assert.equal(isUploadCancellable('processing'), true);
  assert.equal(isUploadCancellable('auth_required'), true);
  assert.equal(isUploadCancellable('completed'), false);
  assert.equal(isUploadTerminal('failed'), true);
  assert.equal(isUploadTerminal('uploading'), false);
});

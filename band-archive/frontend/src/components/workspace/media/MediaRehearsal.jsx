import { useEffect, useRef, useState } from 'react';
import { bandWorkspacePaths } from '../../../services/bandWorkspaceApi.js';
import { RehearsalOptions } from '../../common/RehearsalOptions.jsx';

export function MediaRehearsal({ media, song, band, api, onSaved, onRefresh }) {
  const [selected, setSelected] = useState(String(media.rehearsal_id ?? ''));
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  const target = song.rehearsals?.find(r => String(r.id) === selected);
  const save = async () => {
    if (!target || target.id === media.rehearsal_id || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage('');
    try {
      const result = await api.requestJson(bandWorkspacePaths.mediaRehearsal(band.id, media.id), {
        method: 'PATCH', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rehearsal_id: target.id }),
      });
      if (controller.signal.aborted) return;
      if (result?.media_id !== media.id || result.song_id !== song.id || result.rehearsal_id !== target.id) {
        throw new Error('Unexpected media association');
      }
      onSaved({ id: media.id, rehearsal_id: target.id, rehearsal_date: result.rehearsal_date,
        rehearsal_type: result.rehearsal_type });
      onRefresh();
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error.status === 409
        ? '연결을 변경할 수 없습니다. 공개 범위와 최신 합주 정보를 확인해 주세요.'
        : '합주 연결을 저장하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  if (!song.rehearsals?.length) return <p className="workspace-muted">합주 일정에 이 곡을 먼저 추가해 주세요.</p>;
  return <div className="media-rehearsal-edit workspace-form">
    <label>합주 날짜
      <select value={selected} disabled={busy} onChange={e => { setSelected(e.target.value); setMessage(''); }}>
        <option value="" disabled>합주 선택</option>
        <RehearsalOptions rehearsals={song.rehearsals} />
      </select>
    </label>
    <button className="ui-action-btn" type="button" onClick={save} disabled={busy || !target || target.id === media.rehearsal_id}>
      {busy ? '저장 중…' : '합주 연결 저장'}
    </button>
    {message && <small role="alert">{message}</small>}
  </div>;
}

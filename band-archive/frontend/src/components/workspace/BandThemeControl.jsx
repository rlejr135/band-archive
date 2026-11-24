import { useEffect, useId, useRef, useState } from 'react';
import { BAND_THEMES, normalizeBandTheme } from '../../services/bandThemes.js';
import { bandWorkspacePaths } from '../../services/bandWorkspaceApi.js';

// Mount under a band/account-keyed boundary so leaving that scope cancels a save.
export const BandThemeControl = ({ band, api, onSaved }) => {
  const theme = normalizeBandTheme(band.theme);
  const canEdit = band.permissions?.can_edit_band_theme === true;
  const dialog = useRef(null);
  const controllerRef = useRef(null);
  const titleId = useId();
  const [draft, setDraft] = useState(theme);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => () => { controllerRef.current?.abort(); }, []);

  if (!canEdit) return null;

  const open = () => {
    setDraft(theme);
    setError('');
    setSaved(false);
    dialog.current.showModal();
  };

  const save = async (event) => {
    event.preventDefault();
    if (controllerRef.current || draft === theme) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setSaving(true);
    setError('');
    try {
      const result = await api.requestJson(bandWorkspacePaths.bandTheme(band.id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme: draft }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const updated = result?.band;
      if (String(updated?.id) !== String(band.id) || updated.slug !== band.slug || updated.theme !== draft) {
        throw new Error('Unexpected band theme response');
      }
      onSaved(updated.theme);
      setSaved(true);
      dialog.current?.close();
    } catch (saveError) {
      if (!controller.signal.aborted) setError(saveError.status === 403 || saveError.status === 404
        ? '이 밴드의 테마를 변경할 권한이 없습니다.'
        : '테마를 저장하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      if (!controller.signal.aborted) {
        controllerRef.current = null;
        setSaving(false);
      }
    }
  };

  return <div className="band-theme-control">
    <button type="button" className="secondary-btn" aria-haspopup="dialog" onClick={open}>밴드 테마</button>
    <span role="status" className="band-theme-status">{saved ? '밴드 테마를 저장했습니다.' : ''}</span>
    <dialog ref={dialog} className="band-theme-dialog" aria-labelledby={titleId} onCancel={(event) => {
      if (controllerRef.current) event.preventDefault();
    }}>
      <form className="workspace-form" onSubmit={save} aria-busy={saving}>
        <h2 id={titleId}>밴드 테마 변경</h2>
        <fieldset className="band-theme-palette" disabled={saving}>
          <legend>테마 색상</legend>
          <div className="band-theme-swatches">
            {BAND_THEMES.map(({ id, name }) => (
              <label key={id} className="ui-action-btn band-theme-option">
                <input type="radio" name={titleId} value={id} aria-label={name}
                  checked={draft === id} onChange={() => setDraft(id)} autoFocus={theme === id} />
                <span className="band-theme-swatch" data-band-theme={id} aria-hidden="true">
                  {draft === id && <span className="band-theme-check">✓</span>}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="workspace-muted">{BAND_THEMES.find(({ id }) => id === draft)?.description}</p>
        {error && <p className="workspace-error" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="secondary-btn" disabled={saving} onClick={() => dialog.current.close()}>취소</button>
          <button type="submit" className="primary-btn" disabled={saving || draft === theme}>{saving ? '저장 중…' : '저장'}</button>
        </div>
      </form>
    </dialog>
  </div>;
};

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { createAuthenticatedApiClient } from '../../services/authApiClient.js';
import { bandWorkspacePaths } from '../../services/bandWorkspaceApi.js';
import { normalizeBandTheme } from '../../services/bandThemes.js';
import { BandThemeControl } from '../workspace/BandThemeControl.jsx';
import '../workspace/BandWorkspace.css';
import '../workspace/BandThemes.css';

function ThemeSettings({ slug, api }) {
  const [band, setBand] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api.requestJson(bandWorkspacePaths.bandThemeManagement(slug), { signal: controller.signal, cache: 'no-store' })
      .then((response) => {
        if (controller.signal.aborted) return;
        if (response?.band?.slug !== slug || response.band.permissions?.can_edit_band_theme !== true) {
          setError('이 밴드의 테마를 변경할 권한이 없습니다.');
          return;
        }
        setBand(response.band);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('밴드를 찾을 수 없거나 테마를 변경할 권한이 없습니다.');
      });
    return () => controller.abort();
  }, [api, slug]);

  if (error) return <p role="alert">{error}</p>;
  if (!band) return <p role="status">밴드 설정을 불러오는 중입니다…</p>;
  return <section className="band-theme-management-result" data-band-theme={normalizeBandTheme(band.theme)} aria-label={`${band.name} 테마 설정`}>
    <h2>{band.name}</h2>
    <BandThemeControl band={band} api={api} onSaved={(theme) => setBand((current) => ({ ...current, theme }))} />
  </section>;
}

export function BandThemeManagementRoute() {
  const { user, getAccessToken, refreshSession } = useAuth();
  const api = useMemo(() => createAuthenticatedApiClient({ getAccessToken, refreshSession }), [getAccessToken, refreshSession]);
  const [slug, setSlug] = useState('');

  function findBand(event) {
    event.preventDefault();
    setSlug(String(new FormData(event.currentTarget).get('slug') || '').trim().toLowerCase());
  }

  return <main className="band-introduction-page">
    <Link className="secondary-btn" to="/account">내 밴드</Link>
    <h1>밴드 테마 관리</h1>
    <form className="workspace-form" onSubmit={findBand}>
      <label htmlFor="theme-band-slug">밴드 주소명</label>
      <input id="theme-band-slug" name="slug" required />
      <div className="form-actions"><button className="primary-btn" type="submit">밴드 찾기</button></div>
    </form>
    {slug && <ThemeSettings key={`${user?.id}:${slug}`} slug={slug} api={api} />}
  </main>;
}

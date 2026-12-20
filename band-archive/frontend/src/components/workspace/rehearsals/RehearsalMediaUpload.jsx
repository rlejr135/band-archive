import { useContext, useEffect } from 'react';
import { UploadContext } from '../../../context/UploadContext.jsx';
import { isActiveBandMembership } from '../../../services/bandMembership.js';
import { BandUploadInput } from '../BandUploadInput.jsx';

export const RehearsalMediaUpload = ({ band, item, onMediaComplete }) => {
  const upload = useContext(UploadContext);
  const subscribe = upload?.subscribeMediaCompletion;
  const canUpload = Boolean(upload) && isActiveBandMembership(band.membership);

  useEffect(() => {
    if (!canUpload || !subscribe || !onMediaComplete) return undefined;
    const matchesDetail = ({ target, media }) => media?.id && String(target?.bandId) === String(band.id);
    return subscribe({ bandId: band.id, rehearsalId: item.id }, (event) => {
      if (matchesDetail(event) || event.prior?.some(matchesDetail)) onMediaComplete();
    });
  }, [band.id, canUpload, item.id, onMediaComplete, subscribe]);

  if (!canUpload) return null;
  const songs = (item.songs || []).filter((song) => Number.isSafeInteger(song?.id) && song.id > 0);

  return <section aria-label="합주 미디어 업로드" className="rehearsal-upload">
    {songs.length === 0 && <p className="workspace-muted">미디어를 올리려면 일정에 곡을 연결해 주세요.</p>}
    {songs.length > 0 && <BandUploadInput compact band={band} songs={songs} rehearsalId={item.id} parentVisibility={item.effective_visibility || item.visibility} />}
  </section>;
};

import { useEffect, useId, useRef, useState } from 'react';
import { useWorkspace } from '../WorkspaceContext.jsx';
import { ContentWorkspace } from '../ContentWorkspace.jsx';
import { validDay } from '../availabilityState.js';
import { SongDetail } from './SongDetail.jsx';
import { SongForm } from './SongForm.jsx';
import './SongWorkspace.css';

const dateLabel = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', timeZone: 'Asia/Seoul',
});

const RehearsalDates = ({ song, today, popover, setPopover }) => {
  const root = useRef(null);
  const trigger = useRef(null);
  const id = useId();
  const dates = (song.rehearsals || []).filter(({ date, rehearsal_type }) =>
    validDay(date) && date <= today && rehearsal_type !== 'LIVE'
  ).map(({ date }) => date);
  const open = popover?.songId === song.id;
  useEffect(() => {
    if (!open) return;
    const outside = event => { if (!root.current.contains(event.target)) setPopover(null); };
    const escape = event => {
      if (event.key !== 'Escape') return;
      if (root.current.contains(document.activeElement)) trigger.current.focus();
      setPopover(null);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, setPopover]);
  const show = pinned => {
    const { top, bottom } = trigger.current.getBoundingClientRect();
    const below = window.innerHeight - bottom;
    const above = below < 260 && top > below;
    setPopover({ songId: song.id, pinned, above, space: Math.max(80, (above ? top : below) - 12) });
  };
  return <div ref={root} className="song-history"
    onPointerEnter={event => { if (event.pointerType !== 'touch' && !popover?.pinned) show(false); }}
    onPointerLeave={() => { if (open && !popover.pinned && !root.current.contains(document.activeElement)) setPopover(null); }}
    onBlur={event => { if (open && !event.currentTarget.contains(event.relatedTarget)) setPopover(null); }}>
    <button type="button" ref={trigger} className="ui-action-btn song-count"
      aria-expanded={open} aria-controls={open ? id : undefined} aria-describedby={open ? id : undefined}
      onFocus={() => { if (!open) show(false); }}
      onClick={() => { if (open && popover.pinned) setPopover(null); else show(true); }}>
      합주 {dates.length}회
    </button>
    {open && <div id={id} className="song-dates" role="region" aria-label={`${song.title} 합주 날짜`} tabIndex={0}
      style={{ [popover.above ? 'bottom' : 'top']: '100%', maxHeight: Math.min(248, popover.space) }}>
      <strong>합주 날짜</strong>
      {dates.length ? dates.sort().reverse().map((date, index) =>
        <time key={index} dateTime={date}>{dateLabel.format(new Date(date))}</time>
      ) : <p>표시할 합주 기록이 없습니다.</p>}
    </div>}
  </div>;
};

export const SongWorkspace = () => {
  const { band, workspaceKey } = useWorkspace();
  return <SongContentWorkspace key={`${workspaceKey}:${band.id}:songs`} />;
};

const SongContentWorkspace = () => {
  const [popover, setPopover] = useState(null);
  return <ContentWorkspace kind="song" Form={SongForm} Detail={SongDetail}
    renderMeta={(entry, visibility) => <>
      <span>{entry.artist}</span>
      <small>{visibility}{entry.status && ` · ${entry.status}`}</small>
    </>}
    renderExtra={(entry, today) => <RehearsalDates song={entry} today={today} popover={popover} setPopover={setPopover} />}
  />;
};

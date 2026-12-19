import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { safeExternalHttpUrl } from '../../../services/safeExternalUrl.js';
import { youtubeVideoId } from '../../../services/youtubeVideoId.js';
import { useCollection } from '../useCollection.js';
import { YouTubePlayer } from './YouTubePlayer.jsx';
import { comparisonPlayback } from './comparisonPlayback.js';
import './PracticeComparison.css';

const names = ['원곡', '연습곡'];
const time = seconds => {
  const tenths = Math.round(seconds * 10);
  return Math.floor(tenths/600) + ':' + (tenths%600/10).toFixed(1).padStart(4,'0');
};

function Track({ index, duration, range, edit, position, children }) {
  const [a,b] = range;
  const name = names[index];
  return <section className={position != null ? 'pc-track pc-active' : 'pc-track'}>
    <div className="pc-title"><b>0{index+1}</b> {name} <small>{index ? '개인 연습 기록' : 'YouTube'}</small>
      <strong>{position != null ? time(position) : duration ? (b-a).toFixed(1)+'초' : ''}</strong>
    </div>
    {children}
    <div className={b-a < duration*.12 ? 'pc-rail pc-near' : 'pc-rail'}>
      <div style={{ left:100*a/(duration||1)+'%', width:100*(b-a)/(duration||1)+'%' }} />
      {position != null && <i style={{left:100*position/duration+'%'}} />}
      {range.map((value,j) => <input type="range" key={j} min="0" max={duration || 1} step=".1" value={value}
        aria-label={name+(j ? ' B 끝' : ' A 시작')} aria-valuetext={time(value)} disabled={!duration}
        onChange={e => edit(j, Number(e.target.value))} />)}
    </div>
    <div className="pc-edits">{range.map((value,j) => {
      const key = j ? 'B' : 'A';
      const label = name+' '+key;
      return <div key={key}>
        <button className="ui-action-btn" disabled={!duration || value <= (j ? a+.5 : 0)}
          aria-label={label+' 0.1초 앞당기기'} onClick={() => edit(j,value-.1)}>−</button>
        <button className="ui-action-btn" disabled={!duration} aria-label={label+' 현재 위치로 설정'}
          title="현재 위치로 설정" onClick={() => edit(j)}><b>{key}</b> {duration ? time(value) : '–:––'}</button>
        <button className="ui-action-btn" disabled={!duration || value >= (j ? duration : b-.5)}
          aria-label={label+' 0.1초 늦추기'} onClick={() => edit(j,value+.1)}>+</button>
      </div>;
    })}</div>
  </section>;
}

function Players({ videoId, file, retry, onRefresh }) {
  const [youtube, setYoutube] = useState(null);
  const media = useRef(null);
  const playback = useRef(null);
  const [status, setStatus] = useState({active:0});
  const [error, setError] = useState('');
  const [durations,setDurations] = useState([0,0]);
  const [selection, setSelection] = useState([null,null]);
  const ranges = durations.map((duration,i) => selection[i] || [0, Math.min(duration, 8)]);
  const ready = youtube && durations.every(d => d >= .5) && !error;
  const video = file.type === 'video' && file.url;
  const Media = video ? 'video' : 'audio';
  function duration(index, seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const value = Math.floor(seconds*10)/10;
    if (value < .5) return setError('0.5초 이상의 영상이나 음원이 필요합니다.');
    setDurations(prev => prev[index] === value ? prev : prev.map((v,i) => index === i ? value : v));
  }
  useEffect(() => {
    if (!youtube) return;
    const controller = comparisonPlayback(youtube, media.current, setStatus);
    playback.current = controller;
    const timer = setInterval(() => {
      const length = youtube.getDuration();
      if (length > 0) {
        duration(0,length);
        clearInterval(timer);
      }
    }, 250);
    return () => { clearInterval(timer); controller.dispose(); playback.current = null; };
  }, [youtube]);

  function edit(i,j,value) {
    const [a,b] = ranges[i];
    const point = Math.round((value ?? (i ? media.current.currentTime : youtube.getCurrentTime()))*10)/10;
    const limit = Math.min(durations[i], Math.max(0, point));
    const next = j ? [a, Math.max(limit,a+.5)] : [Math.min(limit,durations[i]-.5), b];
    if (!j && next[0] > b-.5) next[1] = Math.min(durations[i],next[0]+8);
    if (status.running || status.resume != null) playback.current?.reset();
    setSelection(prev => prev.map((r,k) => i === k ? next : r));
  }
  function fail(message) {
    playback.current?.dispose();
    setYoutube(null);
    setError(message);
  }
  const { active, running, position, resume, message } = status;
  const lengths = ranges.map(([a,b]) => b-a);
  const elapsed = (active ? lengths[0] : 0) + (position ?? resume ?? ranges[active][0]) - ranges[active][0];
  if (error) return <p role="alert">{error} <button className="ui-action-btn" onClick={() => { onRefresh?.(); retry(); }}>다시 시도</button></p>;
  return <>
    <div className="pc-pair">
      <Track index={0} duration={durations[0]} range={ranges[0]} edit={(j,v) => edit(0,j,v)} position={active===0 ? position ?? resume : null}>
        <YouTubePlayer videoId={videoId} onReady={setYoutube} onError={fail}
          onPlaying={() => { playback.current?.manualPlay(0); if (youtube) duration(0,youtube.getDuration()); }}
          onPaused={() => playback.current?.paused(0)} onEnded={() => playback.current?.ended(0)} />
      </Track>
      <Track index={1} duration={durations[1]} range={ranges[1]} edit={(j,v) => edit(1,j,v)} position={active===1 ? position ?? resume : null}>
        <div className={video ? 'pc-media' : 'pc-media pc-audio'}>
          {!video && <strong>♫ {file.name}</strong>}
          <Media ref={media} src={file.url || file.audio_url} controls playsInline preload="auto"
            onLoadedMetadata={e => duration(1,e.currentTarget.duration)}
            onPlay={() => { if (playback.current) playback.current.manualPlay(1); else youtube?.pauseVideo(); }}
            onPause={() => playback.current?.paused(1)} onEnded={() => playback.current?.ended(1)}
            onError={() => fail('연습 기록을 재생하지 못했습니다. 다시 시도해 주세요.')} />
        </div>
      </Track>
    </div>
      <footer>
        <button className="ui-action-btn pc-play" disabled={!ready} onClick={() => playback.current?.toggle(ranges)}>
          {running ? 'Ⅱ　일시정지' : resume != null ? '▶　이어 듣기' : '▶　비교 재생'}</button>
        <button className="ui-action-btn pc-reset" disabled={!ready} aria-label="원곡 A로 돌아가기" title="원곡 A로 돌아가기"
          onClick={() => { playback.current.reset(); youtube.seekTo(ranges[0][0],true); media.current.currentTime=ranges[1][0]; }}>↺</button>
        <div className="pc-cycle">
          <div className="pc-order">{names.map((name,i) => <span key={name} aria-current={i===active}>
            {name} {time(ranges[i][0])} – {time(ranges[i][1])} {i ? '↻' : '→'}</span>)}</div>
          {ready && <div className="pc-progress" aria-hidden="true">
            <i style={{flex:lengths[0]}}/><i style={{flex:lengths[1]}}/>
            <b style={{left:100*elapsed/(lengths[0]+lengths[1])+'%'}}/>
          </div>}
        </div>
      </footer>
      <p role="status">{message || (!durations[0] ? 'YouTube 재생 시간이 표시되지 않으면 원곡의 재생 버튼을 눌러 주세요.' :
        'A 또는 B를 누르면 현재 위치가 설정됩니다. 손잡이를 끌거나 ± 버튼으로 0.1초씩 조절하세요.')}</p>
  </>;
}

export function PracticeComparison({ file, onClose, onRefresh }) {
  const dialog = useRef(null);
  const songs = useCollection('songs');
  const [selected, select] = useState('');
  const [attempt,retry] = useState(0);
  const song = songs.entries.find(s => String(s.id) === selected);
  const videoId = youtubeVideoId(safeExternalHttpUrl(typeof song?.link === 'string' ? song.link.trim() : null));
  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog className="pc-dialog" aria-label="원곡과 비교" ref={dialog} onCancel={onClose}>
    <header><div><small>개인 연습 기록 / {file.name}</small><h2>원곡과 비교</h2></div>
      <button className="ui-action-btn" onClick={onClose}>닫기</button></header>
    <div className="pc-picker">
      <label>밴드 곡<select value={selected} onChange={e => select(e.target.value)}>
        <option value="">곡을 선택하세요</option>
        {songs.entries.map(s => <option key={s.id} value={s.id}>{s.title} · {s.artist}</option>)}
      </select></label>
      {songs.loading ? '불러오는 중…' : songs.error ? <button className="ui-action-btn" onClick={songs.refresh}>곡 다시 불러오기</button>
        : songs.pagination?.has_more && <button className="ui-action-btn" onClick={songs.loadMore}>곡 더 보기</button>}
    </div>
    {videoId && (file.url || file.audio_url) ? <Players key={JSON.stringify([selected, videoId, file.url, file.audio_url, attempt])} file={file} videoId={videoId}
      retry={() => retry(n => n+1)} onRefresh={onRefresh} /> :
      <p role="status">{videoId ? '연습 기록을 불러오지 못했습니다. 닫고 재생 정보를 새로고침해 주세요.' :
        song ? '사용 가능한 YouTube 링크가 없습니다. 곡 정보에서 원곡 링크를 확인해 주세요.' :
        !songs.loading && !songs.entries.length ? '표시할 수 있는 곡이 없습니다.' : '밴드 곡을 선택하면 등록된 YouTube 원곡을 불러옵니다.'}</p>}
  </dialog>;
}

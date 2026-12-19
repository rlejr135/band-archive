import { useRef, useState } from 'react';
import { INITIAL_VIEWPORTS } from 'storybook/viewport';
import { formatPracticeTime, getPracticeLoopDecision, validatePracticeLoop } from '../services/practicePlayback.js';
import sample from './practice-sample.webm?no-inline';
import MediaPlayer from '../components/common/MediaPlayer.jsx';
import './PracticeLoop.css';

const example = { start: 8, end: 16 };
const empty = { start: null, end: null };
const options = [
  ['한 줄 도구막대', '재생 화면을 넓게 쓰면서 구간을 바로 바꿔요.'],
  ['시작·끝 버튼과 스위치', '큰 버튼으로 시간을 찍고 스위치로 반복을 켜요.'],
  ['파형 위에 구간 표시', '곡 전체에서 반복할 부분의 위치와 길이를 봐요.'],
  ['버튼 하나로 순서대로', '시작과 끝을 차례로 찍으면 바로 반복해요.'],
];
const time = value => value === null ? '–:––' : formatPracticeTime(value);

function Icon({ reset = false }) {
  return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d={reset ? 'M3 11a9 9 0 1 1 2.7 7M3 4v7h7' : 'M17 2l4 4-4 4M21 6H8a5 5 0 0 0-5 5v1m4 10-4-4 4-4M3 18h13a5 5 0 0 0 5-5v-1'} />
  </svg>;
}

function Wave({ start, end, position, duration, active }) {
  return <div className="lp-wave" aria-hidden="true">
    {Array.from({ length: 88 }, (_, i) => {
      const point = i / 87 * duration;
      const inside = start !== null && end !== null && point >= start && point <= end;
      return <i key={i} className={inside ? active ? 'playing' : 'marked' : ''}
        style={{ height: `${12 + Math.abs(42 * Math.sin(i * 7) + 32 * Math.cos(i * 3.5) + 10 * Math.sin(i / 5))}%` }} />;
    })}
    {[start, end, position].map((value, i) => value !== null && <b key={i} style={{ left: `${value / duration * 100}%` }} />)}
  </div>;
}

function LoopOption({ index, position, duration, range, active, mark, toggle, clearRange }) {
  const { start, end } = range;
  const { valid, reason } = validatePracticeLoop({ ...range, duration });
  const single = index === 3;
  const marker = (point) => <button className="ui-action-btn lp-marker" disabled={!duration} onClick={() => mark(point)}
    aria-label={`현재 위치를 ${point === 'start' ? '시작' : '끝'}으로 설정`}>
    <span>{point === 'start' ? 'A' : 'B'}{index === 1 && (point === 'start' ? ' 시작' : ' 끝')}</span>
    <strong>{time(range[point])}</strong>
  </button>;
  const clear = <button className="ui-action-btn lp-reset" aria-label="구간 지우기" title="구간 지우기"
    disabled={start === null && end === null} onClick={clearRange}><Icon reset /></button>;
  const repeat = <button className="ui-action-btn lp-repeat" aria-pressed={active} disabled={!valid}
    onClick={toggle}><Icon />{active ? '반복 중' : '반복'}</button>;
  const message = valid ? `${Number((end - start).toFixed(1))}초 구간 · ${active ? '반복 중' : '반복 꺼짐'}`
    : start === null && end === null ? '시작할 위치를 정해 주세요.'
    : start === null ? '시작 위치를 찍어 주세요.' : end === null ? '끝 위치를 찍어 주세요.' : reason;
  return <article className={`lp-option lp-${index}`} aria-label={options[index][0]}>
    <h2><span>0{index + 1}</span>{options[index][0]}</h2>
    <p>{options[index][1]}</p>
    <div className="lp-controls">
      {index === 0 && <div className="lp-row">{marker('start')}{marker('end')}{repeat}{clear}</div>}
      {index === 1 && <>
        <div className="lp-row">{marker('start')}{marker('end')}</div>
        <div className="lp-row">
          <button className="ui-action-btn lp-switch" role="switch" aria-checked={active}
            onClick={toggle} disabled={!valid}><Icon />구간 반복<i /></button>
          {clear}
        </div>
      </>}
      {index === 2 && <>
        <Wave {...range} position={position} duration={duration || 1} active={active} />
        <div className="lp-row">{marker('start')}{repeat}{marker('end')}{clear}</div>
      </>}
      {single && <>
        <div className="lp-interval"><span>A</span>{time(start)}<i /><span>B</span>{time(end)}</div>
        <div className="lp-row">
          {valid ? repeat : <button className="ui-action-btn lp-step" disabled={!duration} onClick={() => mark(start === null ? 'start' : 'end', true)}>
            {start === null ? '시작점 찍기' : '끝점 찍고 반복'} · {time(position)}
          </button>}
          {clear}
        </div>
      </>}
    </div>
    <small role="status">{message}</small>
  </article>;
}

function LoopComparison() {
  const video = useRef(null);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [range, setRange] = useState(empty);
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');

  const seek = seconds => {
    video.current.currentTime = seconds;
    setPosition(seconds);
  };
  const startLoop = next => {
    setActive(true);
    seek(next.start);
    video.current.play().catch(cause => {
      if (cause.name !== 'AbortError') setError('영상의 재생 버튼을 눌러 주세요.');
    });
  };
  const mark = (point, autoStart = false) => {
    const time = video.current.currentTime;
    const next = point === 'start' ? { start: time, end: null } : { ...range, end: time };
    setRange(next);
    if (!validatePracticeLoop({ ...next, duration }).valid) setActive(false);
    else if (autoStart) startLoop(next);
  };
  const clearRange = () => { setRange(empty); setActive(false); };
  const toggle = () => active ? setActive(false) : startLoop(range);
  const sync = ({ currentTarget: media }) => {
    const decision = getPracticeLoopDecision({ ...range, time: media.currentTime, duration, enabled: active });
    if (decision.shouldLoop && !media.paused && !media.seeking) seek(decision.seekTime);
    else setPosition(media.currentTime);
  };
  return <main className="loop-preview">
    <header className="lp-player">
      <video ref={video} controls playsInline preload="auto" aria-label="합주 연습 샘플" src={sample}
        onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
        onTimeUpdate={sync} onSeeked={sync}
        onPlay={() => setError('')} onEnded={() => { if (active) startLoop(range); }}
        onError={() => setError('샘플 영상을 불러오지 못했습니다.')} />
      <div className="lp-panel">
        <div className="lp-tools">
          <h1>구간 반복</h1>
          <div className="lp-presets">
            <button className="ui-action-btn" disabled={!duration} onClick={() => { clearRange(); seek(0); }}>처음부터 설정</button>
            <button className="ui-action-btn" disabled={!duration} onClick={() => { setRange(example); startLoop(example); }}><Icon />반복 예시</button>
          </div>
        </div>
        <p>영상 재생 중 시작과 끝을 찍어 보세요. 네 시안에 같은 구간이 적용됩니다.</p>
        <div className="lp-position">
          <strong>{time(position)}</strong>
          <input type="range" aria-label="재생 위치" min="0" max={duration} step="0.1" disabled={!duration}
            value={position} onChange={event => seek(Number(event.target.value))} aria-valuetext={time(position)} />
          <span>{time(duration)}</span>
        </div>
        {error && <small role="alert">{error}</small>}
      </div>
    </header>
    <section className="lp-grid">{options.map(([label], index) =>
      <LoopOption key={label} index={index} {...{ position, duration, range, active, mark, toggle, clearRange }} />)}</section>
  </main>;
}

export default {
  title: 'Design/Practice Loop',
  component: LoopComparison,
  parameters: { layout: 'fullscreen', viewport: { options: INITIAL_VIEWPORTS } },
};
export const Player = {
  render: () => <main style={{ maxWidth: 720, margin: '0 auto', padding: 'clamp(8px, 3vw, 24px)' }}>
    <MediaPlayer preload="auto" file={{ type: 'video', name: '합주 연습 · 120 BPM', url: sample, audio_url: sample }} />
  </main>,
};
export const PlayerMobile = { ...Player, globals: { viewport: { value: 'iphone12', isRotated: false } } };
export const Compare = {};
export const Mobile = { globals: { viewport: { value: 'iphone12', isRotated: false } } };

import { useState } from 'react';
import { INITIAL_VIEWPORTS } from 'storybook/viewport';
import { formatPracticeTime, validatePracticeLoop } from '../services/practicePlayback.js';
import './PracticeLoop.css';

const duration = 184;
const example = { start: 48, end: 82 };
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

function Wave({ start, end, position, active }) {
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

function LoopOption({ index, position, preset }) {
  const [range, setRange] = useState(preset ? example : empty);
  const [active, setActive] = useState(preset);
  const { start, end } = range;
  const { valid, reason } = validatePracticeLoop({ ...range, duration });
  const single = index === 3;
  const mark = (point) => {
    const next = { ...range, [point]: position };
    setRange(next);
    setActive((single || active) && validatePracticeLoop({ ...next, duration }).valid);
  };
  const marker = (point) => <button className="ui-action-btn lp-marker" onClick={() => mark(point)}
    aria-label={`현재 위치를 ${point === 'start' ? '시작' : '끝'}으로 설정`}>
    <span>{point === 'start' ? 'A' : 'B'}{index === 1 && (point === 'start' ? ' 시작' : ' 끝')}</span>
    <strong>{time(range[point])}</strong>
  </button>;
  const clear = <button className="ui-action-btn lp-reset" aria-label="구간 지우기" title="구간 지우기"
    disabled={start === null && end === null} onClick={() => { setRange(empty); setActive(false); }}><Icon reset /></button>;
  const repeat = <button className="ui-action-btn lp-repeat" aria-pressed={active} disabled={!valid}
    onClick={() => setActive(!active)}><Icon />{active ? '반복 중' : '반복'}</button>;
  const message = valid ? `${end - start}초 구간 · ${active ? '반복 중' : '반복 꺼짐'}`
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
            onClick={() => setActive(!active)} disabled={!valid}><Icon />구간 반복<i /></button>
          {clear}
        </div>
      </>}
      {index === 2 && <>
        <Wave {...range} position={position} active={active} />
        <div className="lp-row">{marker('start')}{repeat}{marker('end')}{clear}</div>
      </>}
      {single && <>
        <div className="lp-interval"><span>A</span>{time(start)}<i /><span>B</span>{time(end)}</div>
        <div className="lp-row">
          {valid ? repeat : <button className="ui-action-btn lp-step" onClick={() => mark(start === null ? 'start' : 'end')}>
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
  const [position, setPosition] = useState(64);
  const [preset, setPreset] = useState(true);
  const [version, setVersion] = useState(0);
  return <main className="loop-preview">
    <header>
      <h1>구간 반복</h1>
      <div className="lp-presets">{['처음부터 설정', '반복 중 예시'].map((label, i) =>
        <button className="ui-action-btn" key={label} aria-pressed={preset === Boolean(i)}
          onClick={() => { setPreset(Boolean(i)); setPosition(i ? 64 : 48); setVersion(v => v + 1); }}>{label}</button>)}</div>
    </header>
    <div className="lp-position">
      <label htmlFor="practice-position">재생 위치</label>
      <strong>{time(position)}</strong>
      <input type="range" id="practice-position" min="0" max={duration} value={position} onChange={e => setPosition(Number(e.target.value))} aria-valuetext={time(position)} />
      <span>{time(duration)}</span>
    </div>
    <section className="lp-grid" key={version}>{options.map(([label], index) =>
      <LoopOption key={label} index={index} position={position} preset={preset} />)}</section>
  </main>;
}

export default {
  title: 'Design/Practice Loop',
  component: LoopComparison,
  parameters: { layout: 'fullscreen', viewport: { options: INITIAL_VIEWPORTS } },
};
export const Compare = {};
export const Mobile = { globals: { viewport: { value: 'iphone12', isRotated: false } } };

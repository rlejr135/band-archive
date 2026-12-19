import { useEffect, useRef, useState } from 'react';
import { INITIAL_VIEWPORTS } from 'storybook/viewport';
import original from './practice-sample.webm?no-inline';
import take from './practice-take.webm?no-inline';
import './ComparePractice.css';

const modes = ['파형 맞추기', '나란히 듣기', '집중 듣기'];
const labels = ['원곡', '연습곡'];
const defaults = [[4, 8], [20, 24]];
const clock = t => '0:' + t.toFixed(1).padStart(4, '0');
const lengthOf = ([a,b]) => b-a;
const colors = ['#d1ed7b', '#93ceff'];

function waveform(buffer) {
  const data = buffer.getChannelData(0);
  return Array.from({ length: 144 }, (_, i) => {
    const width = Math.floor(data.length / 144);
    let sum = 0;
    for (let j = i*width; j < (i+1)*width; j += 8) sum += data[j] ** 2;
    return Math.sqrt(sum/width);
  });
}

// Assemble the two selected excerpts into one loop so the audio clock handles each handoff.
function useComparison(ranges) {
  const context = useRef(null);
  const source = useRef(null);
  const started = useRef(0);
  const [clips, setClips] = useState([]);
  const [error, setError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const ctx = new AudioContext();
    context.current = ctx;
    const abort = new AbortController();
    Promise.all([original, take].map(async url => {
      const response = await fetch(url, { signal: abort.signal });
      const audio = await ctx.decodeAudioData(await response.arrayBuffer());
      return { audio, peaks: waveform(audio) };
    })).then(result => {
      if (!abort.signal.aborted) setClips(result);
    }).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => { abort.abort(); ctx.close(); };
  }, []);
  const stop = () => {
    source.current?.stop();
    source.current = null;
    setPlaying(false);
    setElapsed(0);
  };
  const first = lengthOf(ranges[0]);
  const total = first + lengthOf(ranges[1]);
  const active = elapsed < first ? 0 : 1;
  const position = ranges[active][0] + elapsed - (active ? first : 0);
  useEffect(() => {
    if (!playing) return;
    let frame;
    const start = started.current;
    const tick = () => {
      setElapsed((context.current.currentTime - start) % total);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, total]);
  function toggle() {
    if (playing) {
      source.current.stop();
      setPlaying(false);
      return;
    }
    const ctx = context.current;
    ctx.resume().catch(() => setError(true));
    const rate = ctx.sampleRate;
    const mix = ctx.createBuffer(2, Math.round(total * rate), rate);
    clips.forEach(({ audio }, i) => {
      const [a,b] = ranges[i];
      for (let ch=0; ch<2; ch++) {
        const samples = audio.getChannelData(ch % audio.numberOfChannels);
        mix.copyToChannel(samples.subarray(Math.round(a*rate), Math.round(b*rate)), ch, i ? Math.round(first*rate) : 0);
      }
    });
    const node = ctx.createBufferSource();
    node.buffer = mix;
    node.loop = true;
    node.connect(ctx.destination);
    started.current = ctx.currentTime - elapsed;
    node.start(0, elapsed);
    source.current = node;
    setPlaying(true);
  }
  return { clips, error, playing, active, position, elapsed, total, stop, toggle };
}

function Track({ index, range, clip, onEdit, current, mode, playing }) {
  const [a,b] = range;
  const name = labels[index];
  const peaks = clip?.peaks || [];
  const max = Math.max(...peaks, .001);
  return <section className={'cp-track' + (current != null ? ' cp-current' : '')} style={{ '--ink': colors[index] }}>
    <div className="cp-row">
      <span className="cp-source">{index ? '02' : '01'}</span>
      <h2>{name}</h2><span className="cp-meta">{index ? '개인 연습 기록' : 'YouTube'}</span>
      <strong className="cp-duration">{current != null && playing ? '재생 중  ' + clock(current) : lengthOf(range).toFixed(1)+'초'}</strong>
    </div>
    {mode === 1 && <div className={'cp-art cp-art-'+index}>
      <div className="cp-disc" /><b>{index ? 'Take 03' : 'Blue Hour'}</b>
      <small>{index ? 'GUITAR  /  03' : 'NIGHT WAVE'}</small>
    </div>}
    <div className="cp-rail">
      <div className="cp-wave" aria-hidden="true">
        {peaks.map((v,i) => <i key={i} style={{height: (8+90*v/max)+'%', background: i/144*32 >= a && i/144*32 < b ? 'var(--ink)' : undefined}} />)}
        <div className="cp-band" style={{left:a/32*100+'%',width:(b-a)/32*100+'%'}}/>
        {current != null && <em style={{left: current/32*100+'%'}}/>}
      </div>
      {range.map((value,i) => <input type="range" key={i} aria-label={name + (i ? ' B 끝' : ' A 시작')} aria-valuetext={clock(value)}
        min="0" max="32" step=".1" value={value} onChange={e => onEdit(i, Number(e.target.value))} />)}
    </div>
    <div className="cp-edits">{range.map((value,i) => {
      const key = i ? 'B' : 'A';
      return <div key={key}>
        <button className="ui-action-btn" aria-label={name+' '+key+' 0.1초 앞당기기'} disabled={i ? value<=a+.5 : !value} onClick={() => onEdit(i,value-.1)}>−</button>
        <span><b>{key}</b> {clock(value)}</span>
        <button className="ui-action-btn" aria-label={name+' '+key+' 0.1초 늦추기'} disabled={i ? value>=32 : value>=b-.5} onClick={() => onEdit(i,value+.1)}>+</button>
      </div>;
    })}</div>
  </section>;
}

function Studio({ initial, fromLog }) {
  const [mode,setMode] = useState(initial);
  const [ranges,setRanges] = useState(defaults);
  const session = useComparison(ranges);
  const { active, position, playing, clips, elapsed, total, error, stop, toggle } = session;
  const [song,setSong] = useState(fromLog ? '' : 'blue');
  function edit(track, point, next) {
    const [a,b] = ranges[track];
    const value = Math.round(next*10)/10;
    const updated = point ? [a,Math.min(32,Math.max(a+.5,value))] : [Math.max(0,Math.min(b-.5,value)),b];
    stop();
    setRanges(ranges.map((r,i) => i === track ? updated : r));
  }
  const ready = song === 'blue';
  return <main className={'cp cp-mode-'+mode} style={{'--now': colors[active]}}>
    <nav aria-label="시안 선택">{modes.map((title,i) => <button className="ui-action-btn" key={title} aria-pressed={i===mode} onClick={() => setMode(i)}>
      <small>0{i+1}</small> {title}</button>)}</nav>
    <header>
      <div><small>개인 연습 기록 / Blue Hour · 기타 테이크 03</small>
        <h1>원곡과 비교</h1></div>
      <label>밴드 곡
        <select value={song} onChange={e => { stop(); setSong(e.target.value); setRanges(defaults); }}>
          <option value="">곡을 선택하세요</option>
          <option value="blue">Blue Hour · 나이트 웨이브</option>
          <option value="night">밤의 파도 · 나이트 웨이브</option>
        </select>
      </label>
    </header>
    {!ready ? <section className="cp-empty" role="status">{song ? '이 곡에는 YouTube 링크가 없습니다. 곡 정보에 원곡 링크를 등록하거나 다른 곡을 선택해 주세요.' : '밴드 곡을 선택하면 등록된 YouTube 원곡을 불러옵니다.'}</section> : <>
      {mode===2 && <div className="cp-stage">
        <div><small>{playing ? '지금 재생 중' : '재생 위치'}</small><h2>{labels[active]}</h2><span>다음 → {labels[1-active]}</span></div>
        <div className="cp-dial" style={{'--fill':(position-ranges[active][0])/lengthOf(ranges[active])*360+'deg'}}><strong>{(ranges[active][1]-position).toFixed(1)}<small>초 남음</small></strong></div>
      </div>}
      <div className="cp-tracks">{ranges.map((range,i) => <Track key={i} index={i} range={range} mode={mode} playing={playing} clip={clips[i]}
        current={active===i ? position : null} onEdit={(point,value) => edit(i,point,value)} />)}</div>
      <footer>
        <div className="cp-transport">
          <button className="ui-action-btn cp-play" disabled={clips.length!==2 || error} onClick={toggle}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="currentColor"><path d={playing ? 'M4 3h4v14H4zM12 3h4v14h-4z' : 'M4 2L18 10L4 18Z'}/></svg>
            {playing ? '일시정지' : elapsed ? '이어 듣기' : '비교 재생'}
          </button>
          <button className="ui-action-btn cp-back" onClick={stop} title="원곡 A로 돌아가기" aria-label="원곡 A로 돌아가기">↺</button>
        </div>
        <div className="cp-cycle">
          <div className="cp-row"><b style={{color: active===0 ? colors[0] : undefined}}>원곡</b>→<b style={{color: active===1 ? colors[1] : undefined}}>연습곡</b>↻<span>{clock(elapsed)} / {clock(total)}</span></div>
          <div className="cp-line">{ranges.map((range,i) => <i key={i} style={{flex:lengthOf(range),background:colors[i]}}/>)}<em style={{left: elapsed/total*100+'%'}}/></div>
        </div>
      </footer>
      <p role="status">{error ? '샘플을 재생할 수 없습니다.' : '파형의 양 끝을 끌거나 ± 버튼으로 0.1초씩 조절하세요. 구간을 바꾸면 원곡 A부터 다시 시작할 수 있어요.'}</p>
      <small>시안에서는 YouTube와 개인 녹음 대신 두 가지 샘플 음원이 재생됩니다.</small>
    </>}
  </main>;
}

function Preview({ initial=0, fromLog=false }) {
  const [open,setOpen] = useState(!fromLog);
  if (open) return <Studio initial={initial} fromLog={fromLog} />;
  return <main className="cp"><header><div><small>개인 연습 기록</small><h1>Blue Hour · 기타 테이크 03</h1></div>
    <button className="ui-action-btn cp-play" onClick={() => setOpen(true)}>원곡과 비교</button></header>
    <audio src={take} controls /></main>;
}

export default { title:'Design/Compare Practice', component: Preview, parameters:{layout:'fullscreen',viewport:{options:INITIAL_VIEWPORTS}} };
export const Waveforms = {};
export const SideBySide = {args:{initial:1}};
export const Focus = {args:{initial:2}};
export const FromLog = {args:{fromLog:true}};
export const Mobile = {globals:{ viewport:{value:'iphone12',isRotated:false} }};

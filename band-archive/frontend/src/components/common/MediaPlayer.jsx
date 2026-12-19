import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getMediaType } from '../../services/mediaPresentation';
import { getCommentTimestampSeekPlan } from '../../services/commentTimestamp';
import { captureModeTransition, clampPracticeMarkers, clampPracticeTime, consumeModeTransition, createPracticePlaybackState, formatPracticeTime, getPracticeLoopDecision, normalizePracticeRate, PRACTICE_PLAYBACK_RATES, validatePracticeLoop } from '../../services/practicePlayback';
import './MediaPlayer.css';

// Playback owns only media-element state. Upload subscriptions, processing
// requests, mutations and signed-URL refreshes belong to the screen wrapper.
const MediaPlayerInstance = ({ file, playbackIdentity, onPlaybackController, onPlaybackError, onRefresh, refreshing = false, refreshError = false, showTitle = true, preload = 'metadata', songDetail = false }) => {
  const sourceKey = playbackIdentity;
  const initialPracticeState = createPracticePlaybackState();
  const [isPlaying, setIsPlaying] = useState(initialPracticeState.isPlaying);
  const [isRadioMode, setIsRadioMode] = useState(() => getMediaType(file || {}) === 'video' && !file?.url && Boolean(file?.audio_url));
  const [currentTime, setCurrentTime] = useState(initialPracticeState.currentTime);
  const [duration, setDuration] = useState(initialPracticeState.duration);
  const [playbackRate, setPlaybackRate] = useState(initialPracticeState.playbackRate);
  const [markers, setMarkers] = useState(initialPracticeState.markers);
  const [loopEnabled, setLoopEnabled] = useState(initialPracticeState.loopEnabled);
  const [practiceStatus, setPracticeStatus] = useState('');
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const mediaRef = useRef(null);
  const transitionRef = useRef(null);
  const pendingSeekRef = useRef(null);
  const markersRef = useRef(markers);
  const loopRef = useRef(loopEnabled);
  const durationRef = useRef(duration);
  const rateRef = useRef(playbackRate);
  const attachMedia = useCallback((node) => {
    const previous = mediaRef.current;
    if (!node && previous) {
      // The URL may have expired while this content remains selected. Capture
      // before replacing the element, just as for a video/audio mode switch.
      transitionRef.current = captureModeTransition(transitionRef.current, {
        time: previous.currentTime, playing: !previous.paused, volume: previous.volume,
        rate: rateRef.current, markers: markersRef.current, loopEnabled: loopRef.current,
      }, sourceKey);
      if (!previous.paused) previous.pause();
    }
    mediaRef.current = node;
  }, [sourceKey]);

  useEffect(() => { markersRef.current = markers; }, [markers]);
  useEffect(() => { loopRef.current = loopEnabled; }, [loopEnabled]);
  useEffect(() => { durationRef.current = duration; }, [duration]);
  useEffect(() => { rateRef.current = playbackRate; }, [playbackRate]);
  useEffect(() => {
    if (!onPlaybackController) return undefined;
    onPlaybackController({
      getCurrentTime: () => {
        const time = mediaRef.current?.currentTime;
        return Number.isFinite(time) && time >= 0 ? time : null;
      },
      seekTo: (value) => {
        const media = mediaRef.current;
        const mediaDuration = media?.duration;
        const plan = getCommentTimestampSeekPlan(value, mediaDuration);
        if (!plan.accepted) return false;
        if (plan.pending || !media) {
          pendingSeekRef.current = plan.time;
          return true;
        }
        media.currentTime = plan.time;
        setCurrentTime(plan.time);
        return true;
      },
    });
    return () => onPlaybackController(null);
  }, [onPlaybackController]);

  if (!file) return null;
  const mediaType = getMediaType(file);
  const isVideo = mediaType === 'video';
  const isAudio = mediaType === 'audio';
  const isImage = mediaType === 'image';
  const isDocument = mediaType === 'document';
  const videoUrl = isVideo ? file.url : null;
  const audioUrl = file.audio_url || (isAudio ? file.url : null);
  const radioReady = isVideo && Boolean(videoUrl && audioUrl);
  const radioModeActive = isVideo && Boolean(audioUrl) && (isRadioMode || !videoUrl);
  const mediaUrl = radioModeActive || isAudio ? audioUrl : file.url;
  const processing = ['queued', 'pending', 'processing'].includes(file.transcoding_status);
  const processingFailed = isVideo && file.transcoding_status === 'failed';
  const showPlaybackRefresh = (isVideo || isAudio) && (playbackFailed || refreshError || !mediaUrl || processingFailed || (isVideo && processing));
  const loopValidation = validatePracticeLoop({ ...markers, duration });

  const syncDuration = () => {
    const media = mediaRef.current;
    if (!media) return;
    const nextDuration = Number.isFinite(media.duration) && media.duration > 0 ? media.duration : Number.NaN;
    durationRef.current = nextDuration;
    setDuration(nextDuration);
    if (!Number.isFinite(nextDuration)) {
      if (loopRef.current) { loopRef.current = false; setLoopEnabled(false); setPracticeStatus('재생 길이를 확인할 수 없어 구간 반복을 끕니다.'); }
      return;
    }
    const nextMarkers = clampPracticeMarkers(markersRef.current, nextDuration);
    markersRef.current = nextMarkers;
    setMarkers(nextMarkers);
    const validation = validatePracticeLoop({ ...nextMarkers, duration: nextDuration });
    if (loopRef.current && !validation.valid) { loopRef.current = false; setLoopEnabled(false); setPracticeStatus(validation.reason); }
  };

  const restorePlayback = () => {
    const restore = consumeModeTransition(transitionRef.current, sourceKey);
    const media = mediaRef.current;
    if (!media) return;
    syncDuration();
    if (!restore) {
      const pending = pendingSeekRef.current;
      if (pending !== null && Number.isFinite(durationRef.current)) {
        const nextTime = clampPracticeTime(pending, durationRef.current);
        media.currentTime = nextTime;
        setCurrentTime(nextTime);
        pendingSeekRef.current = null;
      }
      return;
    }
    const nextDuration = durationRef.current;
    const nextTime = clampPracticeTime(restore.time, nextDuration);
    const nextRate = normalizePracticeRate(restore.rate);
    const nextMarkers = Number.isFinite(nextDuration) ? clampPracticeMarkers(restore.markers, nextDuration) : restore.markers;
    const validation = validatePracticeLoop({ ...nextMarkers, duration: nextDuration });
    media.currentTime = nextTime;
    media.volume = restore.volume;
    media.playbackRate = nextRate;
    setCurrentTime(nextTime); rateRef.current = nextRate; setPlaybackRate(nextRate);
    markersRef.current = nextMarkers; setMarkers(nextMarkers);
    loopRef.current = restore.loopEnabled && validation.valid; setLoopEnabled(loopRef.current);
    if (restore.loopEnabled && !validation.valid) setPracticeStatus(validation.reason);
    transitionRef.current = null;
    if (pendingSeekRef.current !== null && Number.isFinite(nextDuration)) {
      const pendingTime = clampPracticeTime(pendingSeekRef.current, nextDuration);
      media.currentTime = pendingTime;
      setCurrentTime(pendingTime);
      pendingSeekRef.current = null;
    }
    if (restore.playing) resumePlayback(media);
  };

  const resumePlayback = (media) => {
    // A pending play promise from an older mode must not update the new one.
    try {
      Promise.resolve(media.play()).then(() => {
        if (mediaRef.current === media) setIsPlaying(true);
      }).catch(() => {
        if (mediaRef.current !== media) return;
        setIsPlaying(false);
        setPracticeStatus('브라우저가 자동 재생을 허용하지 않았습니다. 재생 버튼을 눌러주세요.');
      });
    } catch {
      if (mediaRef.current !== media) return;
      setIsPlaying(false);
      setPracticeStatus('브라우저가 자동 재생을 허용하지 않았습니다. 재생 버튼을 눌러주세요.');
    }
  };

  const handleTimeUpdate = () => {
    const media = mediaRef.current;
    if (!media) return;
    const time = Number.isFinite(media.currentTime) ? media.currentTime : 0;
    setCurrentTime(time);
    const decision = getPracticeLoopDecision({ time, ...markersRef.current, duration: durationRef.current, enabled: loopRef.current });
    if (decision.shouldLoop) {
      media.currentTime = decision.seekTime;
      setCurrentTime(decision.seekTime);
      setPracticeStatus(`A–B 반복 중: ${formatPracticeTime(decision.validation.start)}–${formatPracticeTime(decision.validation.end)}`);
    }
  };

  const handleEnded = () => {
    const media = mediaRef.current;
    const decision = getPracticeLoopDecision({ time: durationRef.current, ...markersRef.current, duration: durationRef.current, enabled: loopRef.current });
    if (media && decision.shouldLoop) { media.currentTime = decision.seekTime; resumePlayback(media); return; }
    setIsPlaying(false);
  };

  const seekTo = (seconds) => {
    const media = mediaRef.current;
    if (!media || !Number.isFinite(durationRef.current)) return;
    const nextTime = clampPracticeTime(seconds, durationRef.current);
    media.currentTime = nextTime; setCurrentTime(nextTime);
  };
  const seekBy = seconds => seekTo(mediaRef.current?.currentTime + seconds);
  const setMarker = (marker) => {
    if (!Number.isFinite(durationRef.current)) { setPracticeStatus('재생 길이를 확인한 뒤 A–B 구간을 설정하세요.'); return; }
    const time = clampPracticeTime(mediaRef.current?.currentTime, durationRef.current);
    const nextMarkers = marker === 'start' ? { start: time, end: null } : { ...markersRef.current, end: time };
    const validation = validatePracticeLoop({ ...nextMarkers, duration: durationRef.current });
    markersRef.current = nextMarkers; setMarkers(nextMarkers);
    if (loopRef.current && !validation.valid) { loopRef.current = false; setLoopEnabled(false); }
    setPracticeStatus(marker === 'start' ? '끝 위치에서 B를 눌러 주세요.' : validation.valid ? '반복을 누르면 설정한 구간이 반복됩니다.' : validation.reason);
  };
  const toggleLoop = () => {
    const validation = validatePracticeLoop({ ...markersRef.current, duration: durationRef.current });
    if (!validation.valid) { setPracticeStatus(validation.reason); return; }
    const nextEnabled = !loopRef.current;
    loopRef.current = nextEnabled; setLoopEnabled(nextEnabled);
    const media = mediaRef.current;
    if (songDetail && nextEnabled && media && (media.currentTime < validation.start || media.currentTime >= validation.end)) {
      seekTo(validation.start);
    }
    setPracticeStatus(nextEnabled ? `A–B 반복: ${formatPracticeTime(validation.start)}–${formatPracticeTime(validation.end)}` : 'A–B 반복을 껐습니다.');
  };
  const clearPracticeLoop = () => { markersRef.current = { start: null, end: null }; loopRef.current = false; setMarkers(markersRef.current); setLoopEnabled(false); setPracticeStatus('A–B 구간을 지웠습니다.'); };
  const changeRate = (value) => { const nextRate = normalizePracticeRate(value); if (mediaRef.current) mediaRef.current.playbackRate = nextRate; rateRef.current = nextRate; setPlaybackRate(nextRate); setPracticeStatus(`재생 속도 ${nextRate}배`); };
  const changeMode = (radio) => {
    const media = mediaRef.current;
    if (radio === isRadioMode) return;
    if (media) transitionRef.current = captureModeTransition(transitionRef.current, { time: media.currentTime, playing: !media.paused, volume: media.volume, rate: rateRef.current, markers: markersRef.current, loopEnabled: loopRef.current }, sourceKey);
    setIsRadioMode(radio);
  };
  const handlePlaybackError = (event) => {
    if (event.currentTarget !== mediaRef.current) return;
    setPlaybackFailed(true);
    onPlaybackError?.(event);
  };
  const mediaProps = { ref: attachMedia, src: mediaUrl, controls: true, onCanPlay: () => setPlaybackFailed(false), onError: handlePlaybackError, onPlay: () => setIsPlaying(true), onPause: () => setIsPlaying(false), onLoadedMetadata: (event) => { if (event.currentTarget === mediaRef.current) restorePlayback(); }, onDurationChange: syncDuration, onTimeUpdate: handleTimeUpdate, onEnded: handleEnded, onRateChange: (event) => { const nextRate = normalizePracticeRate(event.currentTarget.playbackRate); rateRef.current = nextRate; setPlaybackRate(nextRate); } };
  const audioMode = radioModeActive || isAudio;
  const hasDuration = Number.isFinite(duration) && duration > 0;
  const position = hasDuration ? currentTime / duration * 100 : 0;
  const practiceControls = (isVideo || isAudio) && mediaUrl && <div className="practice-controls" role="group" aria-label="연습 재생 도구">
    {songDetail && (audioMode || (hasDuration && markers.start !== null)) && <div className={audioMode ? 'song-audio-transport' : 'song-video-range'}>
      {audioMode && <button type="button" className="ui-action-btn song-play" aria-label={isPlaying ? '일시정지' : '재생'}
        onClick={() => isPlaying ? mediaRef.current.pause() : resumePlayback(mediaRef.current)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d={isPlaying ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M6 3l15 9-15 9z'} />
        </svg>
      </button>}
      <div className="song-position" style={{ '--progress': position + '%' }}>
        {audioMode && <input type="range" min="0" max={hasDuration ? duration : 0} step="any" value={currentTime}
          disabled={!hasDuration} aria-label="재생 위치" aria-valuetext={formatPracticeTime(currentTime)}
          onChange={event => seekTo(event.target.valueAsNumber)} />}
        {hasDuration && markers.start !== null && <span aria-hidden="true" className="song-interval" style={{
          left: markers.start / duration * 100 + '%',
          width: loopValidation.valid ? (markers.end - markers.start) / duration * 100 + '%' : 0,
        }} />}
      </div>
    </div>}
    {(!songDetail || audioMode) && <div className="practice-time" aria-live={songDetail ? 'off' : 'polite'}>{formatPracticeTime(currentTime)} / {Number.isFinite(duration) ? formatPracticeTime(duration) : '--:--'}</div>}
    <div className="practice-actions">
      {[-5, 5].map(seconds => <button key={seconds} className={songDetail ? 'ui-action-btn' : undefined} type="button" onClick={() => seekBy(seconds)} disabled={!hasDuration} aria-label={seconds < 0 ? '5초 뒤로 이동' : '5초 앞으로 이동'}>
        {songDetail ? <svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none">
          <path transform={seconds > 0 ? 'translate(24 0) scale(-1 1)' : undefined} d="M3 11a9 9 0 1 1 2.7 7M3 4v7h7" />
        </svg> : seconds < 0 ? '−' : '+'}5초
      </button>)}
      <label className="practice-rate-label">{!songDetail && '속도 '}<select value={playbackRate} onChange={(event) => changeRate(event.target.value)} aria-label="재생 속도">{PRACTICE_PLAYBACK_RATES.map((rate) => <option key={rate} value={rate}>{songDetail ? (rate === 1 ? '1.0' : rate) + '×' : rate + '배'}</option>)}</select></label>
    </div>
    <div className="practice-loop">
      {['start', 'end'].map(point => (
        <button key={point} type="button" className="ui-action-btn practice-marker" onClick={() => setMarker(point)}
          disabled={!Number.isFinite(duration)} aria-label={point === 'start' ? '현재 위치를 A 시작으로 설정' : '현재 위치를 B 끝으로 설정'}>
          <span>{point === 'start' ? 'A' : 'B'}</span>
          <strong>{markers[point] === null ? (songDetail ? (point === 'start' ? '시작' : '끝') : '–:––') : formatPracticeTime(markers[point])}</strong>
        </button>
      ))}
      <button type="button" className="ui-action-btn practice-repeat" onClick={toggleLoop} disabled={!loopValidation.valid} aria-pressed={loopEnabled} aria-label="A-B 구간 반복">
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 2l4 4-4 4M21 6H8a5 5 0 0 0-5 5v1m4 10-4-4 4-4M3 18h13a5 5 0 0 0 5-5v-1" />
        </svg>
        {loopEnabled ? '반복 중' : '반복'}
      </button>
      <button type="button" className="ui-action-btn practice-reset" onClick={clearPracticeLoop} disabled={markers.start === null && markers.end === null} aria-label="A-B 구간 지우기" title="구간 지우기">
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 11a9 9 0 1 1 2.7 7M3 4v7h7" />
        </svg>
      </button>
    </div>
    <p className="practice-status" role="status">{songDetail ? practiceStatus : practiceStatus || (loopValidation.valid ? `A–B ${formatPracticeTime(loopValidation.start)}–${formatPracticeTime(loopValidation.end)} 준비됨` : loopValidation.reason) || (isPlaying ? '재생 중' : '일시정지')}</p>
  </div>;

  return <div className={songDetail ? 'media-player song-detail-player' : 'media-player'}><div className="player-header">{showTitle && <div className="player-info"><span className="player-icon">{radioModeActive ? '📻' : (isVideo ? '🎬' : (isAudio ? '🎵' : (isImage ? '🖼️' : '📄')))}</span><span className="player-title">{file.name}</span></div>}{radioReady && <div className="media-mode-controls" role="group" aria-label="재생 모드"><button type="button" aria-pressed={!radioModeActive} className={radioModeActive ? 'secondary-btn' : 'primary-btn'} onClick={() => changeMode(false)}>{songDetail && <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="2" y="5" width="13" height="14" rx="2"/><path d="M15 10l7-4v12l-7-4"/></svg>}영상</button><button type="button" aria-pressed={radioModeActive} className={radioModeActive ? 'primary-btn' : 'secondary-btn'} onClick={() => changeMode(true)}>{songDetail && <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 16v-4a9 9 0 0 1 18 0v4"/><rect x="3" y="12" width="5" height="9" rx="2"/><rect x="16" y="12" width="5" height="9" rx="2"/></svg>}음원만 듣기</button></div>}</div><div className="player-content">
    {!radioModeActive && isVideo && mediaUrl && <><video key={`video-${mediaUrl}`} {...mediaProps} preload={preload} playsInline className="video-player">브라우저가 영상을 지원하지 않습니다.</video>{practiceControls}</>}
    {audioMode && mediaUrl && <div className="audio-player-container">{!songDetail && <div className="audio-visualizer"><div className="album-art">{radioModeActive ? '📻' : '🎵'}</div><div className="audio-info"><div className="audio-mode-badge">{radioModeActive ? 'RADIO MODE' : 'AUDIO'}</div>{showTitle && <div className="audio-filename">{file.name}</div>}</div></div>}<audio key={`audio-${mediaUrl}`} {...mediaProps} controls={!songDetail} preload={preload} className="audio-element">브라우저가 오디오를 지원하지 않습니다.</audio>{practiceControls}</div>}
    {isVideo && processing && <div className="media-processing" role="status"><p>{file.transcoding_status === 'processing' ? '음원을 추출 중입니다. 완료되면 음원만 들을 수 있습니다.' : '업로드 완료 · 음원 대기 중입니다.'}</p></div>}
    {processingFailed && <div className="media-processing error" role="alert"><p>음원 추출에 실패했습니다: {file.transcoding_error || '서버 오류'}</p></div>}
    {showPlaybackRefresh && refreshing ? <p className="media-processing" role="status">재생 정보를 확인하는 중입니다…</p> : (playbackFailed || refreshError) && <p className="media-processing error" role="alert">{refreshError ? '재생 정보를 새로고침하지 못했습니다.' : '미디어를 재생할 수 없습니다.'}</p>}
    {onRefresh && showPlaybackRefresh && <button type="button" className="secondary-btn" disabled={refreshing} onClick={onRefresh}>재생 정보 새로고침</button>}
    {isImage && mediaUrl && <div className="image-preview"><img src={mediaUrl} alt={file.name} className="preview-image" /></div>}{isDocument && mediaUrl && <div className="document-preview"><a href={mediaUrl} target="_blank" rel="noreferrer" className="document-link">📄 {file.name} 다운로드</a></div>}{!mediaUrl && <div className="no-preview"><p>재생 가능한 파일이 없습니다.</p></div>}
  </div></div>;
};

const MediaPlayer = (props) => {
  const identity = props.playbackIdentity ?? props.file?.id ?? props.file?.url ?? `${props.file?.name || ''}:${props.file?.audio_url || ''}`;
  return <MediaPlayerInstance key={identity} {...props} playbackIdentity={identity} />;
};

export default MediaPlayer;

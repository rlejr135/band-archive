import { useEffect, useLayoutEffect, useRef } from 'react';

const apiUrl = 'https://www.youtube.com/iframe_api';
const embedHost = 'https://www.youtube-nocookie.com';
const timeoutMs = 15000;
const loadError = 'YouTube 플레이어를 불러오지 못했습니다. 다시 시도해 주세요.';
let loading;

function loadPlayer() {
  if (typeof window.YT?.Player === 'function') return Promise.resolve(window.YT.Player);
  if (loading) return loading;

  loading = new Promise((resolve, reject) => {
    const script = document.querySelector(`script[src="${apiUrl}"]`) || document.createElement('script');
    const previous = window.onYouTubeIframeAPIReady;
    const timeout = window.setTimeout(fail, timeoutMs);

    function finish() {
      window.clearTimeout(timeout);
      script.removeEventListener('error', fail);
      if (window.onYouTubeIframeAPIReady === ready) window.onYouTubeIframeAPIReady = previous;
      loading = null;
    }
    function fail() {
      finish();
      script.remove();
      reject(new Error(loadError));
    }
    function ready() {
      if (typeof window.YT?.Player === 'function') {
        finish();
        resolve(window.YT.Player);
      } else {
        fail();
      }
      previous?.();
    }

    window.onYouTubeIframeAPIReady = ready;
    script.addEventListener('error', fail);
    if (!script.isConnected) {
      script.src = apiUrl;
      script.async = true;
      document.head.append(script);
    }
  });
  return loading;
}

function createFrame(videoId) {
  const url = new URL(`/embed/${videoId}`, embedHost);
  url.search = new URLSearchParams({
    enablejsapi: '1', controls: '1', playsinline: '1', origin: window.location.origin,
  });
  const frame = document.createElement('iframe');
  frame.src = url.href;
  frame.title = 'YouTube 원곡';
  frame.width = frame.height = '100%';
  frame.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
  frame.allowFullscreen = true;
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  return frame;
}

export function YouTubePlayer({ videoId, ...callbacks }) {
  const root = useRef(null);
  const handlers = useRef(callbacks);
  useLayoutEffect(() => { handlers.current = callbacks; });

  useEffect(() => {
    const container = root.current;
    let active = true;
    let player;
    let timeout;

    function dispose() {
      active = false;
      window.clearTimeout(timeout);
      player?.destroy();
      player = null;
      container.replaceChildren();
    }

    function fail(message) {
      if (!active) return;
      dispose();
      handlers.current.onError?.(message);
    }

    async function start() {
      if (typeof videoId !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
        queueMicrotask(() => fail('올바른 YouTube 영상 ID가 아닙니다.'));
        return;
      }
      const Player = await loadPlayer();
      if (!active) return;
      const frame = createFrame(videoId);
      container.append(frame);
      timeout = window.setTimeout(() => fail(loadError), timeoutMs);
      player = new Player(frame, {
        host: embedHost,
        events: {
          onReady({ target }) {
            if (!active) return;
            window.clearTimeout(timeout);
            handlers.current.onReady?.(target);
          },
          onStateChange({ data }) {
            if (!active) return;
            if (data === 1) handlers.current.onPlaying?.();
            if (data === 2) handlers.current.onPaused?.();
            if (data === 0) handlers.current.onEnded?.();
          },
          onError({ data }) {
            fail(data === 101 || data === 150
              ? '이 영상은 다른 사이트에서 재생할 수 없습니다.'
              : 'YouTube 영상을 재생할 수 없습니다. 영상 링크와 공개 상태를 확인해 주세요.');
          },
        },
      });
    }

    start().catch(() => fail(loadError));
    return dispose;
  }, [videoId]);

  return <div className="yt-compare-player" ref={root} />;
}
